import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import {
  ChatParticipant,
  Prisma,
  ProductStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ChatUnreadCountDto,
  ConversationDto,
  MarkConversationReadDto,
  MESSAGE_PREVIEW_LENGTH,
  MessageDto,
  MessageListQueryDto,
  MessagePageDto,
  SendMessageDto,
} from './dto/chat.dto';

/**
 * Người đang xem hoặc gửi tin: khách (route `/conversations`) hoặc Seller trả lời
 * thay cửa hàng (route `/seller/conversations`).
 */
export type ChatViewer =
  | { role: 'CUSTOMER'; userId: string }
  | { role: 'SELLER'; userId: string; storeId: string };

const CONVERSATION_SELECT = {
  id: true,
  customerId: true,
  storeId: true,
  lastMessageAt: true,
  lastMessagePreview: true,
  createdAt: true,
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
      logoUrl: true,
      seller: { select: { status: true } },
    },
  },
  customer: { select: { id: true, fullName: true, avatarUrl: true } },
} satisfies Prisma.ConversationSelect;

type ConversationRecord = Prisma.ConversationGetPayload<{
  select: typeof CONVERSATION_SELECT;
}>;

/** Thẻ đơn hàng chỉ hiện phần đơn của cửa hàng trong hội thoại. */
function messageSelect(storeId: string) {
  return {
    id: true,
    conversationId: true,
    senderRole: true,
    body: true,
    createdAt: true,
    product: {
      select: {
        id: true,
        name: true,
        slug: true,
        minPrice: true,
        status: true,
        deletedAt: true,
        images: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: 1,
          select: { url: true },
        },
      },
    },
    order: {
      select: {
        id: true,
        code: true,
        sellerOrders: {
          where: { storeId },
          take: 1,
          select: {
            id: true,
            code: true,
            status: true,
            total: true,
            createdAt: true,
          },
        },
      },
    },
  } satisfies Prisma.MessageSelect;
}

type MessageRecord = Prisma.MessageGetPayload<{
  select: ReturnType<typeof messageSelect>;
}>;

function conversationNotFound(): AppException {
  return new AppException(
    ErrorCode.CONVERSATION_NOT_FOUND,
    'Không tìm thấy cuộc trò chuyện',
    HttpStatus.NOT_FOUND,
  );
}

function attachmentInvalid(message: string): AppException {
  return new AppException(
    ErrorCode.CHAT_ATTACHMENT_INVALID,
    message,
    HttpStatus.BAD_REQUEST,
  );
}

function validationError(field: string, message: string): AppException {
  return new AppException(
    ErrorCode.VALIDATION_ERROR,
    message,
    HttpStatus.BAD_REQUEST,
    [{ field, message }],
  );
}

/** Tin của bên kia: khách đọc tin của Seller và ngược lại. */
function otherRole(viewer: ChatViewer): ChatParticipant {
  return viewer.role === 'CUSTOMER'
    ? ChatParticipant.SELLER
    : ChatParticipant.CUSTOMER;
}

/** Tên cột "đã đọc đến" của người xem. Hằng số trong code, không lấy từ request. */
function lastReadColumn(viewer: ChatViewer): Prisma.Sql {
  return viewer.role === 'CUSTOMER'
    ? Prisma.raw('c.customer_last_read_at')
    : Prisma.raw('c.seller_last_read_at');
}

function participantWhere(viewer: ChatViewer): Prisma.ConversationWhereInput {
  return viewer.role === 'CUSTOMER'
    ? { customerId: viewer.userId }
    : { storeId: viewer.storeId };
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function toConversationDto(
  record: ConversationRecord,
  unreadCount: number,
): ConversationDto {
  return {
    id: record.id,
    store: {
      id: record.store.id,
      name: record.store.name,
      slug: record.store.slug,
      logoUrl: record.store.logoUrl,
      isActive: record.store.seller.status === SellerStatus.APPROVED,
    },
    customer: {
      id: record.customer.id,
      fullName: record.customer.fullName,
      avatarUrl: record.customer.avatarUrl,
    },
    lastMessageAt: record.lastMessageAt,
    lastMessagePreview: record.lastMessagePreview,
    unreadCount,
    createdAt: record.createdAt,
  };
}

function toMessageDto(record: MessageRecord): MessageDto {
  const product = record.product;
  const order = record.order;
  const sellerOrder = order?.sellerOrders[0];
  return {
    id: record.id,
    conversationId: record.conversationId,
    senderRole: record.senderRole,
    body: record.body,
    product: product
      ? {
          id: product.id,
          name: product.name,
          slug: product.slug,
          thumbnailUrl: product.images[0]?.url ?? null,
          minPrice: product.minPrice,
          isAvailable:
            product.status === ProductStatus.ACTIVE &&
            product.deletedAt === null,
        }
      : null,
    order:
      order && sellerOrder
        ? {
            orderId: order.id,
            orderCode: order.code,
            sellerOrderId: sellerOrder.id,
            sellerOrderCode: sellerOrder.code,
            status: sellerOrder.status,
            total: sellerOrder.total,
            createdAt: sellerOrder.createdAt,
          }
        : null,
    createdAt: record.createdAt,
  };
}

/**
 * Chat khách – cửa hàng (doc 03 mục 6.15). Module ghi `conversations` và `messages`;
 * đọc `stores`, `products`, `orders` để kiểm tra và dựng thẻ đính kèm.
 * Không dùng WebSocket: frontend hỏi tin mới bằng `after` (polling).
 */
@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Khách mở cuộc trò chuyện với một cửa hàng; đã có thì trả lại cuộc cũ.
   * Mỗi cặp khách – cửa hàng chỉ có một cuộc (unique customer_id, store_id).
   */
  async startConversation(
    customerId: string,
    storeId: string,
  ): Promise<ConversationDto> {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, seller: { status: SellerStatus.APPROVED } },
      select: { id: true, seller: { select: { userId: true } } },
    });
    if (!store) {
      throw new AppException(
        ErrorCode.STORE_NOT_FOUND,
        'Không tìm thấy cửa hàng',
        HttpStatus.NOT_FOUND,
      );
    }
    if (store.seller.userId === customerId) {
      throw new AppException(
        ErrorCode.CANNOT_CHAT_OWN_STORE,
        'Không thể nhắn tin với cửa hàng của chính bạn',
        HttpStatus.BAD_REQUEST,
      );
    }

    const viewer: ChatViewer = { role: 'CUSTOMER', userId: customerId };
    const key = { customerId_storeId: { customerId, storeId } };
    let record = await this.prisma.conversation.findUnique({
      where: key,
      select: CONVERSATION_SELECT,
    });
    if (!record) {
      try {
        record = await this.prisma.conversation.create({
          data: { customerId, storeId },
          select: CONVERSATION_SELECT,
        });
      } catch (error) {
        // Hai tab cùng mở chat lần đầu: request thua đọc lại cuộc vừa được tạo.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          record = await this.prisma.conversation.findUniqueOrThrow({
            where: key,
            select: CONVERSATION_SELECT,
          });
        } else {
          throw error;
        }
      }
    }

    const unread = await this.unreadCounts(viewer, [record.id]);
    return toConversationDto(record, unread.get(record.id) ?? 0);
  }

  /**
   * Các cuộc trò chuyện đã có tin nhắn, tin mới nhất trước. Cuộc vừa mở mà chưa
   * nhắn gì không hiện ở đây (frontend mở thẳng bằng id).
   */
  async listConversations(
    viewer: ChatViewer,
    query: PageQueryDto,
  ): Promise<Paginated<ConversationDto>> {
    const { page, limit } = query;
    const where: Prisma.ConversationWhereInput = {
      ...participantWhere(viewer),
      lastMessageAt: { not: null },
    };

    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: CONVERSATION_SELECT,
      }),
      this.prisma.conversation.count({ where }),
    ]);

    const unread = await this.unreadCounts(
      viewer,
      rows.map((row) => row.id),
    );
    return Paginated.of(
      rows.map((row) => toConversationDto(row, unread.get(row.id) ?? 0)),
      page,
      limit,
      total,
    );
  }

  async getConversation(
    viewer: ChatViewer,
    conversationId: string,
  ): Promise<ConversationDto> {
    const record = await this.findConversation(viewer, conversationId);
    const unread = await this.unreadCounts(viewer, [record.id]);
    return toConversationDto(record, unread.get(record.id) ?? 0);
  }

  /**
   * Tin nhắn của một cuộc, luôn trả cũ trước mới sau.
   * - Không có `after`: trang tin mới nhất, hoặc cũ hơn `before` (cuộn lên).
   *   `hasMore` cho biết còn tin cũ hơn.
   * - Có `after`: các tin mới hơn mốc đó (polling). `hasMore` cho biết còn tin
   *   mới hơn chưa trả, client hỏi tiếp ngay.
   */
  async listMessages(
    viewer: ChatViewer,
    conversationId: string,
    query: MessageListQueryDto,
  ): Promise<MessagePageDto> {
    if (query.before && query.after) {
      throw validationError(
        'after',
        'Chỉ dùng một trong hai tham số before hoặc after',
      );
    }

    const conversation = await this.findConversation(viewer, conversationId);
    const select = messageSelect(conversation.storeId);
    const take = query.limit + 1;

    if (query.after) {
      const rows = await this.prisma.message.findMany({
        where: { conversationId, createdAt: { gt: new Date(query.after) } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take,
        select,
      });
      return {
        messages: rows.slice(0, query.limit).map(toMessageDto),
        hasMore: rows.length > query.limit,
      };
    }

    const rows = await this.prisma.message.findMany({
      where: {
        conversationId,
        ...(query.before ? { createdAt: { lt: new Date(query.before) } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select,
    });
    return {
      messages: rows.slice(0, query.limit).reverse().map(toMessageDto),
      hasMore: rows.length > query.limit,
    };
  }

  async sendMessage(
    viewer: ChatViewer,
    conversationId: string,
    dto: SendMessageDto,
  ): Promise<MessageDto> {
    const conversation = await this.findConversation(viewer, conversationId);

    if (
      viewer.role === 'CUSTOMER' &&
      conversation.store.seller.status !== SellerStatus.APPROVED
    ) {
      throw new AppException(
        ErrorCode.CHAT_STORE_UNAVAILABLE,
        'Cửa hàng đã ngừng hoạt động, không thể gửi thêm tin nhắn',
        HttpStatus.BAD_REQUEST,
      );
    }

    const body = dto.body ?? '';
    if (dto.productId && dto.orderId) {
      throw validationError(
        'orderId',
        'Mỗi tin chỉ kèm một sản phẩm hoặc một đơn hàng',
      );
    }
    if (body === '' && !dto.productId && !dto.orderId) {
      throw validationError('body', 'Tin nhắn không được để trống');
    }

    let attachmentPreview: string | null = null;
    if (dto.productId) {
      const product = await this.prisma.product.findFirst({
        where: {
          id: dto.productId,
          storeId: conversation.storeId,
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
        select: { name: true },
      });
      if (!product) {
        throw attachmentInvalid(
          'Sản phẩm không thuộc cửa hàng này hoặc không còn được bán',
        );
      }
      attachmentPreview = `[Sản phẩm] ${product.name}`;
    }
    if (dto.orderId) {
      const order = await this.prisma.order.findFirst({
        where: {
          id: dto.orderId,
          customerId: conversation.customerId,
          sellerOrders: { some: { storeId: conversation.storeId } },
        },
        select: { code: true },
      });
      if (!order) {
        throw attachmentInvalid(
          'Đơn hàng không thuộc khách này hoặc không có sản phẩm của cửa hàng',
        );
      }
      attachmentPreview = `[Đơn hàng] #${order.code}`;
    }

    const preview = truncate(
      body !== '' ? body.replace(/\s+/g, ' ') : (attachmentPreview ?? ''),
      MESSAGE_PREVIEW_LENGTH,
    );
    const senderRole =
      viewer.role === 'CUSTOMER'
        ? ChatParticipant.CUSTOMER
        : ChatParticipant.SELLER;

    const message = await this.prisma.$transaction(async (tx) => {
      // Khóa dòng hội thoại: hai tin gửi cùng lúc được ghi lần lượt, và mốc thời gian
      // của tin sau luôn lớn hơn tin trước. Nhờ vậy polling bằng `after` không bỏ sót
      // tin nào dù hai bên gửi cùng một mili giây.
      const locked = await tx.$queryRaw<
        Array<{ last_message_at: Date | null }>
      >`
        SELECT last_message_at FROM conversations
        WHERE id = ${conversationId}::uuid
        FOR UPDATE
      `;
      const last = locked[0]?.last_message_at?.getTime() ?? 0;
      const createdAt = new Date(Math.max(Date.now(), last + 1));

      const created = await tx.message.create({
        data: {
          conversationId,
          senderId: viewer.userId,
          senderRole,
          body,
          productId: dto.productId ?? null,
          orderId: dto.orderId ?? null,
          createdAt,
        },
        select: messageSelect(conversation.storeId),
      });

      // Người gửi đã thấy cả cuộc trò chuyện tới tin mình vừa gửi.
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessageAt: createdAt,
          lastMessagePreview: preview,
          ...(viewer.role === 'CUSTOMER'
            ? { customerLastReadAt: createdAt }
            : { sellerLastReadAt: createdAt }),
        },
      });
      return created;
    });

    return toMessageDto(message);
  }

  /** Đánh dấu đã đọc tới tin mới nhất của cuộc trò chuyện. */
  async markAsRead(
    viewer: ChatViewer,
    conversationId: string,
  ): Promise<MarkConversationReadDto> {
    const conversation = await this.findConversation(viewer, conversationId);
    const lastReadAt = conversation.lastMessageAt;
    if (lastReadAt) {
      await this.prisma.conversation.update({
        where: { id: conversationId },
        data:
          viewer.role === 'CUSTOMER'
            ? { customerLastReadAt: lastReadAt }
            : { sellerLastReadAt: lastReadAt },
      });
    }
    return { lastReadAt };
  }

  /** Số cuộc và số tin của bên kia mà người xem chưa đọc (cho badge, polling 30 giây). */
  async getUnreadCount(viewer: ChatViewer): Promise<ChatUnreadCountDto> {
    const ownerCondition =
      viewer.role === 'CUSTOMER'
        ? Prisma.sql`c.customer_id = ${viewer.userId}::uuid`
        : Prisma.sql`c.store_id = ${viewer.storeId}::uuid`;

    const rows = await this.prisma.$queryRaw<
      Array<{ conversations: number; messages: number }>
    >(Prisma.sql`
      SELECT
        COUNT(DISTINCT m.conversation_id)::int AS conversations,
        COUNT(*)::int AS messages
      FROM messages m
      INNER JOIN conversations c ON c.id = m.conversation_id
      WHERE ${ownerCondition}
        AND m.sender_role = ${otherRole(viewer)}::"chat_participant"
        AND m.created_at > COALESCE(${lastReadColumn(viewer)}, '-infinity'::timestamptz)
    `);
    return {
      conversations: Number(rows[0]?.conversations ?? 0),
      messages: Number(rows[0]?.messages ?? 0),
    };
  }

  private async findConversation(
    viewer: ChatViewer,
    conversationId: string,
  ): Promise<ConversationRecord> {
    const record = await this.prisma.conversation.findFirst({
      where: { id: conversationId, ...participantWhere(viewer) },
      select: CONVERSATION_SELECT,
    });
    if (!record) {
      throw conversationNotFound();
    }
    return record;
  }

  private async unreadCounts(
    viewer: ChatViewer,
    conversationIds: string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (conversationIds.length === 0) {
      return counts;
    }

    const ids = conversationIds.map((id) => Prisma.sql`${id}::uuid`);
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; count: number }>
    >(Prisma.sql`
      SELECT m.conversation_id AS id, COUNT(*)::int AS count
      FROM messages m
      INNER JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id IN (${Prisma.join(ids)})
        AND m.sender_role = ${otherRole(viewer)}::"chat_participant"
        AND m.created_at > COALESCE(${lastReadColumn(viewer)}, '-infinity'::timestamptz)
      GROUP BY m.conversation_id
    `);
    for (const row of rows) {
      counts.set(row.id, Number(row.count));
    }
    return counts;
  }
}
