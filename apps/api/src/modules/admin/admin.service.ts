import { HttpStatus, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Role } from '../../common/auth/auth-user';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import { Paginated } from '../../common/pagination/paginated';
import { statusLabel } from '../../common/utils/status-label';
import { VN_TIME_ZONE } from '../../common/utils/vn-day';
import { findIdsIgnoringAccents } from '../../common/utils/text-search';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
  UserStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { BannedUsersService } from '../auth/banned-users.service';
import { TokenService } from '../auth/token.service';
import {
  lockOrder,
  settleCodPaymentIfFulfilled,
} from '../orders/order-transaction.helpers';
import {
  findPaymentToRefund,
  summarizeRefund,
} from '../payments/refund.helpers';
import { RefundsService } from '../payments/refunds.service';
import { recalculateProductRating } from '../reviews/reviews.service';
import { resolveDateRange } from '../sellers/sellers.service';
import { releaseVoucherRedemptions } from '../vouchers/voucher-redemption.helpers';
import {
  AdminCancelSellerOrderDto,
  AdminRefundPaymentDto,
  AdminResolveRefundDto,
  UpdateAdminProductStatusDto,
  UpdateReviewVisibilityDto,
  UpdateUserStatusDto,
} from './dto/admin-action.dto';
import {
  AdminOrdersQueryDto,
  AdminPaymentsQueryDto,
  AdminProductsQueryDto,
  AdminRevenueQueryDto,
  AdminReviewsQueryDto,
  AdminSellersQueryDto,
  AdminTopStoresQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';
import {
  AdminDailyRevenueDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
  AdminPaymentItemDto,
  AdminProductItemDto,
  AdminReviewItemDto,
  AdminSellerDetailDto,
  AdminSellerOrderDto,
  AdminSellerSummaryDto,
  AdminStatsOverviewDto,
  AdminTopStoreDto,
  AdminUserDetailDto,
  AdminUserItemDto,
} from './dto/admin-response.dto';

/** Khóa cache Redis cho thống kê tổng quan Admin (doc 03 mục 9: TTL 30 giây). */
export const ADMIN_STATS_OVERVIEW_CACHE_KEY = 'admin:stats:overview';
export const ADMIN_STATS_OVERVIEW_TTL_SECONDS = 30;

const DEFAULT_STATS_DAYS = 30;
const MAX_REVENUE_RANGE_DAYS = 90;

const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  userRoles: { select: { role: { select: { name: true } } } },
  seller: { select: { status: true } },
} satisfies Prisma.UserSelect;

/** Các cột của một giao dịch trong trang quản trị, kèm những lần hoàn tiền. */
const ADMIN_PAYMENT_SELECT = {
  id: true,
  orderId: true,
  method: true,
  amount: true,
  status: true,
  providerTxnId: true,
  expiresAt: true,
  paidAt: true,
  createdAt: true,
  refunds: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    select: {
      id: true,
      method: true,
      amount: true,
      status: true,
      providerTxnId: true,
      message: true,
      note: true,
      createdAt: true,
      completedAt: true,
    },
  },
} satisfies Prisma.PaymentSelect;

/** Giao dịch kèm đơn hàng, đủ để tính số tiền cần hoàn. */
const ADMIN_PAYMENT_ITEM_SELECT = {
  ...ADMIN_PAYMENT_SELECT,
  order: {
    select: {
      code: true,
      sellerOrders: { select: { status: true, total: true } },
      payments: { select: { id: true, status: true, paidAt: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

type AdminPaymentRecord = Prisma.PaymentGetPayload<{
  select: typeof ADMIN_PAYMENT_ITEM_SELECT;
}>;

function toAdminPaymentItem({
  order,
  ...payment
}: AdminPaymentRecord): AdminPaymentItemDto {
  return {
    ...payment,
    orderCode: order.code,
    ...summarizeRefund({ ...payment, order }),
  };
}

const ADMIN_SELLER_ORDER_SELECT = {
  id: true,
  code: true,
  status: true,
  subtotal: true,
  shippingFee: true,
  shopDiscount: true,
  platformDiscount: true,
  total: true,
  cancelReason: true,
  confirmedAt: true,
  shippedAt: true,
  deliveredAt: true,
  completedAt: true,
  cancelledAt: true,
  store: { select: { id: true, name: true, slug: true } },
  items: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      productId: true,
      variantId: true,
      productName: true,
      variantName: true,
      sku: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
    },
  },
} satisfies Prisma.SellerOrderSelect;

type AdminUserRecord = Prisma.UserGetPayload<{
  select: typeof ADMIN_USER_SELECT;
}>;

type AdminSellerOrderRecord = Prisma.SellerOrderGetPayload<{
  select: typeof ADMIN_SELLER_ORDER_SELECT;
}>;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly redis: RedisService,
    private readonly events: EventEmitter2,
    private readonly bannedUsers: BannedUsersService,
    private readonly refunds: RefundsService,
  ) {}

  // ===========================================================================
  // 14.1 NGƯỜI DÙNG
  // ===========================================================================

  async listUsers(
    query: AdminUsersQueryDto,
  ): Promise<Paginated<AdminUserItemDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role
        ? { userRoles: { some: { role: { name: query.role } } } }
        : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { fullName: { contains: query.q, mode: 'insensitive' } },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`users u`,
                    id: Prisma.sql`u.id`,
                    createdAt: Prisma.sql`u.created_at`,
                    columns: [Prisma.sql`u.full_name`],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: ADMIN_USER_SELECT,
      }),
      this.prisma.user.count({ where }),
    ]);

    return Paginated.of(rows.map(toAdminUserItem), page, limit, total);
  }

  async getUserDetail(userId: string): Promise<AdminUserDetailDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...ADMIN_USER_SELECT,
        _count: { select: { orders: true } },
        seller: {
          select: {
            id: true,
            businessName: true,
            phone: true,
            status: true,
            store: { select: { name: true, slug: true } },
          },
        },
      },
    });
    if (!user) {
      throw userNotFound();
    }

    return {
      ...toAdminUserItem(user),
      orderCount: user._count.orders,
      seller: user.seller
        ? {
            id: user.seller.id,
            businessName: user.seller.businessName,
            phone: user.seller.phone,
            status: user.seller.status,
            storeName: user.seller.store?.name ?? null,
            storeSlug: user.seller.store?.slug ?? null,
          }
        : null,
    };
  }

  async updateUserStatus(
    adminUserId: string,
    targetUserId: string,
    dto: UpdateUserStatusDto,
  ): Promise<AdminUserItemDto> {
    if (targetUserId === adminUserId && dto.status === UserStatus.BANNED) {
      throw new AppException(
        ErrorCode.CANNOT_BAN_SELF,
        'Không thể tự khóa tài khoản quản trị của chính mình',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!existing) {
      throw userNotFound();
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data: { status: dto.status },
        select: ADMIN_USER_SELECT,
      });

      if (dto.status === UserStatus.BANNED) {
        await this.tokens.revokeAllForUser(targetUserId, tx);
      }

      return user;
    });

    // Sau khi commit: chặn luôn access token còn hạn của user bị khóa (JwtAuthGuard),
    // và bỏ chặn ngay khi mở khóa.
    if (dto.status === UserStatus.BANNED) {
      await this.bannedUsers.markBanned(targetUserId);
    } else {
      await this.bannedUsers.clear(targetUserId);
    }

    return toAdminUserItem(updated);
  }

  // ===========================================================================
  // 14.2 NGƯỜI BÁN
  // ===========================================================================

  async listSellers(
    query: AdminSellersQueryDto,
  ): Promise<Paginated<AdminSellerSummaryDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.SellerWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { businessName: { contains: query.q, mode: 'insensitive' } },
              { store: { name: { contains: query.q, mode: 'insensitive' } } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
              {
                user: { fullName: { contains: query.q, mode: 'insensitive' } },
              },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`sellers s JOIN users u ON u.id = s.user_id LEFT JOIN stores st ON st.seller_id = s.id`,
                    id: Prisma.sql`s.id`,
                    createdAt: Prisma.sql`s.created_at`,
                    columns: [
                      Prisma.sql`s.business_name`,
                      Prisma.sql`st.name`,
                      Prisma.sql`u.full_name`,
                    ],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.seller.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          userId: true,
          businessName: true,
          phone: true,
          taxCode: true,
          status: true,
          rejectionReason: true,
          approvedAt: true,
          createdAt: true,
          store: {
            select: { id: true, name: true, slug: true, logoUrl: true },
          },
          user: {
            select: { id: true, email: true, fullName: true, status: true },
          },
        },
      }),
      this.prisma.seller.count({ where }),
    ]);

    return Paginated.of(rows, page, limit, total);
  }

  async getSellerDetail(sellerId: string): Promise<AdminSellerDetailDto> {
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: {
        id: true,
        userId: true,
        businessName: true,
        phone: true,
        taxCode: true,
        status: true,
        rejectionReason: true,
        approvedAt: true,
        createdAt: true,
        updatedAt: true,
        store: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            logoUrl: true,
            createdAt: true,
            updatedAt: true,
            _count: {
              select: { products: { where: { deletedAt: null } } },
            },
          },
        },
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
    if (!seller) {
      throw new AppException(
        ErrorCode.SELLER_NOT_FOUND,
        'Không tìm thấy hồ sơ người bán',
        HttpStatus.NOT_FOUND,
      );
    }

    const { store, user, ...sellerData } = seller;
    return {
      seller: sellerData,
      store: store
        ? {
            id: store.id,
            name: store.name,
            slug: store.slug,
            description: store.description,
            logoUrl: store.logoUrl,
            productCount: store._count.products,
            createdAt: store.createdAt,
            updatedAt: store.updatedAt,
          }
        : null,
      user,
    };
  }

  // ===========================================================================
  // 14.3 SẢN PHẨM & REVIEW
  // ===========================================================================

  async listProducts(
    query: AdminProductsQueryDto,
  ): Promise<Paginated<AdminProductItemDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ProductWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.storeId ? { storeId: query.storeId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { store: { name: { contains: query.q, mode: 'insensitive' } } },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`products p JOIN stores st ON st.id = p.store_id`,
                    id: Prisma.sql`p.id`,
                    createdAt: Prisma.sql`p.created_at`,
                    columns: [Prisma.sql`p.name`, Prisma.sql`st.name`],
                  }),
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          minPrice: true,
          ratingAvg: true,
          ratingCount: true,
          soldCount: true,
          createdAt: true,
          store: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          images: {
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            take: 1,
            select: { url: true },
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    const items: AdminProductItemDto[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status,
      minPrice: row.minPrice,
      ratingAvg: Number(row.ratingAvg),
      ratingCount: row.ratingCount,
      soldCount: row.soldCount,
      thumbnail: row.images[0]?.url ?? null,
      store: row.store,
      category: row.category,
      createdAt: row.createdAt,
    }));

    return Paginated.of(items, page, limit, total);
  }

  async updateProductStatus(
    productId: string,
    dto: UpdateAdminProductStatusDto,
  ): Promise<{ id: string; status: ProductStatus }> {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true, publishedAt: true },
    });
    if (!existing) {
      throw new AppException(
        ErrorCode.PRODUCT_NOT_FOUND,
        'Không tìm thấy sản phẩm',
        HttpStatus.NOT_FOUND,
      );
    }

    const status = dto.status as ProductStatus;
    // Admin gỡ cấm về ACTIVE: ghi mốc đăng bán nếu chưa có, nhưng không báo người
    // theo dõi (thông báo "sản phẩm mới" chỉ gửi khi Seller tự đăng bán).
    const markPublished =
      status === ProductStatus.ACTIVE && existing.publishedAt === null;
    return this.prisma.product.update({
      where: { id: productId },
      data: { status, ...(markPublished ? { publishedAt: new Date() } : {}) },
      select: { id: true, status: true },
    });
  }

  async listReviews(
    query: AdminReviewsQueryDto,
  ): Promise<Paginated<AdminReviewItemDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ReviewWhereInput = {
      ...(query.productId ? { productId: query.productId } : {}),
      ...(query.isHidden !== undefined ? { isHidden: query.isHidden } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          rating: true,
          comment: true,
          isHidden: true,
          createdAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, email: true, fullName: true } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    return Paginated.of(rows, page, limit, total);
  }

  /**
   * Ẩn hoặc hiện review (doc 05 mục 14.3) và tính lại ratingAvg, ratingCount
   * của sản phẩm từ các review đang hiển thị trong cùng transaction.
   */
  async updateReviewVisibility(
    reviewId: string,
    dto: UpdateReviewVisibilityDto,
  ): Promise<AdminReviewItemDto> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({
        where: { id: reviewId },
        select: { id: true, productId: true },
      });
      if (!existing) {
        throw new AppException(
          ErrorCode.REVIEW_NOT_FOUND,
          'Không tìm thấy đánh giá',
          HttpStatus.NOT_FOUND,
        );
      }

      const updated = await tx.review.update({
        where: { id: reviewId },
        data: { isHidden: dto.isHidden },
        select: {
          id: true,
          rating: true,
          comment: true,
          isHidden: true,
          createdAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, email: true, fullName: true } },
        },
      });

      await recalculateProductRating(tx, existing.productId);

      return updated;
    });
  }

  // ===========================================================================
  // 14.4 ĐƠN HÀNG & THANH TOÁN
  // ===========================================================================

  async listOrders(
    query: AdminOrdersQueryDto,
  ): Promise<Paginated<AdminOrderSummaryDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    let createdAtFilter: Prisma.DateTimeFilter | undefined;
    if (query.from || query.to) {
      const range = resolveDateRange(query.from, query.to, DEFAULT_STATS_DAYS);
      createdAtFilter = {
        ...(query.from ? { gte: range.fromDate } : {}),
        ...(query.to ? { lte: range.toDate } : {}),
      };
    }

    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: 'insensitive' } },
              {
                customer: { email: { contains: query.q, mode: 'insensitive' } },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          code: true,
          status: true,
          paymentMethod: true,
          subtotal: true,
          shippingFee: true,
          shopDiscount: true,
          platformDiscount: true,
          total: true,
          createdAt: true,
          customer: { select: { id: true, email: true, fullName: true } },
          _count: { select: { sellerOrders: true } },
          payments: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { status: true },
          },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const items: AdminOrderSummaryDto[] = rows.map((row) => ({
      id: row.id,
      code: row.code,
      status: row.status,
      paymentMethod: row.paymentMethod,
      subtotal: row.subtotal,
      shippingFee: row.shippingFee,
      shopDiscount: row.shopDiscount,
      platformDiscount: row.platformDiscount,
      total: row.total,
      customer: row.customer,
      sellerOrderCount: row._count.sellerOrders,
      latestPaymentStatus: row.payments[0]?.status ?? null,
      createdAt: row.createdAt,
    }));

    return Paginated.of(items, page, limit, total);
  }

  async getOrderDetail(orderId: string): Promise<AdminOrderDetailDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        code: true,
        status: true,
        paymentMethod: true,
        shippingName: true,
        shippingPhone: true,
        shippingAddress: true,
        subtotal: true,
        shippingFee: true,
        shopDiscount: true,
        platformDiscount: true,
        total: true,
        note: true,
        createdAt: true,
        customer: { select: { id: true, email: true, fullName: true } },
        voucherRedemptions: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            code: true,
            name: true,
            scope: true,
            discountType: true,
            amount: true,
            sellerOrderId: true,
            releasedAt: true,
          },
        },
        sellerOrders: {
          orderBy: { code: 'asc' },
          select: ADMIN_SELLER_ORDER_SELECT,
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          select: ADMIN_PAYMENT_SELECT,
        },
      },
    });
    if (!order) {
      throw orderNotFound();
    }

    return {
      id: order.id,
      code: order.code,
      status: order.status,
      paymentMethod: order.paymentMethod,
      shippingName: order.shippingName,
      shippingPhone: order.shippingPhone,
      shippingAddress: order.shippingAddress,
      subtotal: order.subtotal,
      shippingFee: order.shippingFee,
      shopDiscount: order.shopDiscount,
      platformDiscount: order.platformDiscount,
      total: order.total,
      vouchers: order.voucherRedemptions.map(({ releasedAt, ...v }) => ({
        ...v,
        released: releasedAt !== null,
      })),
      note: order.note,
      customer: order.customer,
      sellerOrderCount: order.sellerOrders.length,
      latestPaymentStatus: order.payments[0]?.status ?? null,
      sellerOrders: order.sellerOrders,
      payments: order.payments.map((p) => toAdminPaymentItem({ ...p, order })),
      createdAt: order.createdAt,
    };
  }

  /**
   * Hủy một seller order ở trạng thái PENDING hoặc CONFIRMED (doc 04 mục 5 & doc 05 mục 14.4).
   * Trong cùng transaction: hoàn tồn kho theo thứ tự variantId, cập nhật trạng thái đơn tổng
   * và đánh dấu thanh toán PAID → REFUND_PENDING (hoặc COD PENDING → CANCELLED).
   */
  async cancelSellerOrder(
    sellerOrderId: string,
    dto: AdminCancelSellerOrderDto,
  ): Promise<AdminSellerOrderDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      // Khóa đơn trước khi đọc trạng thái: admin hủy cùng lúc với khách hủy hoặc
      // seller chuyển trạng thái thì chỉ một thao tác thắng, kho không bị hoàn hai lần.
      await this.lockOrderOfSellerOrder(tx, sellerOrderId);

      const existing = await tx.sellerOrder.findUnique({
        where: { id: sellerOrderId },
        select: {
          id: true,
          code: true,
          orderId: true,
          status: true,
          store: { select: { name: true } },
          items: { select: { variantId: true, quantity: true } },
          order: {
            select: {
              id: true,
              customerId: true,
              status: true,
              paymentMethod: true,
              sellerOrders: { select: { id: true, status: true } },
              payments: {
                select: {
                  id: true,
                  status: true,
                  method: true,
                  paidAt: true,
                },
              },
            },
          },
        },
      });
      if (!existing) {
        throw orderNotFound();
      }

      if (
        existing.status !== SellerOrderStatus.PENDING &&
        existing.status !== SellerOrderStatus.CONFIRMED
      ) {
        throw invalidTransition(
          `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(existing.status)}`,
        );
      }

      if (existing.order.status === OrderStatus.PENDING_PAYMENT) {
        // Như phía seller: đơn online chưa trả tiền thì không hủy từng kiện,
        // vì khách có thể đang thanh toán và kho sẽ bị hoàn sai.
        throw new AppException(
          ErrorCode.ORDER_NOT_PAID,
          'Đơn hàng thanh toán trực tuyến chưa được thanh toán, chờ khách hủy hoặc hết hạn thanh toán',
          HttpStatus.CONFLICT,
        );
      }

      const now = new Date();
      const cancelled = await tx.sellerOrder.updateMany({
        where: { id: existing.id, status: existing.status },
        data: {
          status: SellerOrderStatus.CANCELLED,
          cancelReason: dto.reason,
          cancelledAt: now,
        },
      });
      if (cancelled.count !== 1) {
        throw invalidTransition(
          `Trạng thái kiện hàng đã thay đổi, không thể hủy (đang là ${statusLabel(existing.status)})`,
        );
      }
      const updated = await tx.sellerOrder.findUniqueOrThrow({
        where: { id: existing.id },
        select: ADMIN_SELLER_ORDER_SELECT,
      });

      // Hoàn tồn kho theo thứ tự variantId tăng dần để tránh deadlock.
      const qtyByVariant = new Map<string, number>();
      for (const item of existing.items) {
        qtyByVariant.set(
          item.variantId,
          (qtyByVariant.get(item.variantId) ?? 0) + item.quantity,
        );
      }
      const sortedVariantIds = [...qtyByVariant.keys()].sort();
      for (const variantId of sortedVariantIds) {
        const qty = qtyByVariant.get(variantId) ?? 0;
        if (qty > 0) {
          await tx.inventory.updateMany({
            where: { variantId },
            data: { quantity: { increment: qty } },
          });
        }
      }

      // Tính lại trạng thái đơn tổng.
      const statusesAfter = existing.order.sellerOrders.map((so) =>
        so.id === existing.id ? SellerOrderStatus.CANCELLED : so.status,
      );
      const nextOrderStatus = computeOrderStatus(
        existing.order.status,
        statusesAfter,
      );
      if (nextOrderStatus !== existing.order.status) {
        await tx.order.updateMany({
          where: { id: existing.order.id, status: existing.order.status },
          data: { status: nextOrderStatus },
        });
      }
      await releaseVoucherRedemptions(tx, existing.order.id, now);

      // Cập nhật thanh toán (PAID → REFUND_PENDING; COD PENDING + toàn đơn hủy → CANCELLED).
      const paidPayment = findPaymentToRefund(existing.order.payments);
      if (paidPayment) {
        await tx.payment.updateMany({
          where: { id: paidPayment.id, status: paidPayment.status },
          data: { status: PaymentStatus.REFUND_PENDING },
        });
      } else if (
        nextOrderStatus === OrderStatus.CANCELLED &&
        existing.order.paymentMethod === PaymentMethod.COD
      ) {
        const pendingCod = existing.order.payments.find(
          (p) => p.status === PaymentStatus.PENDING,
        );
        if (pendingCod) {
          await tx.payment.updateMany({
            where: { id: pendingCod.id, status: PaymentStatus.PENDING },
            data: { status: PaymentStatus.CANCELLED },
          });
        }
      } else {
        // Hủy kiện cuối cùng chưa giao có thể làm cả đơn hoàn tất: COD phải thành PAID.
        await settleCodPaymentIfFulfilled(
          tx,
          existing.order,
          statusesAfter,
          now,
        );
      }

      return {
        sellerOrder: updated,
        eventPayload: {
          orderId: existing.order.id,
          sellerOrderId: existing.id,
          sellerOrderCode: existing.code,
          customerId: existing.order.customerId,
          storeName: existing.store.name,
          status: SellerOrderStatus.CANCELLED,
          reason: dto.reason,
        },
      };
    });

    this.events.emit(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      result.eventPayload,
    );
    return result.sellerOrder;
  }

  /**
   * Hoàn tất một seller order thay khách (DELIVERED → COMPLETED, doc 04 mục 5 & doc 05 mục 14.4).
   * Cộng soldCount cho sản phẩm, tính lại trạng thái đơn tổng và đánh dấu COD đã trả tiền.
   */
  async completeSellerOrder(
    sellerOrderId: string,
  ): Promise<AdminSellerOrderDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      // Khóa đơn trước khi đọc trạng thái: admin hoàn tất cùng lúc khách xác nhận
      // đã nhận thì soldCount chỉ được cộng một lần.
      await this.lockOrderOfSellerOrder(tx, sellerOrderId);

      const existing = await tx.sellerOrder.findUnique({
        where: { id: sellerOrderId },
        select: {
          id: true,
          code: true,
          orderId: true,
          status: true,
          store: { select: { name: true } },
          items: { select: { productId: true, quantity: true } },
          order: {
            select: {
              id: true,
              customerId: true,
              status: true,
              paymentMethod: true,
              sellerOrders: { select: { id: true, status: true } },
              payments: { select: { id: true, status: true, method: true } },
            },
          },
        },
      });
      if (!existing) {
        throw orderNotFound();
      }

      if (existing.status !== SellerOrderStatus.DELIVERED) {
        throw invalidTransition(
          `Chỉ có thể hoàn tất kiện hàng đang ở trạng thái "Đã giao" (hiện tại: ${statusLabel(existing.status)})`,
        );
      }

      const now = new Date();
      const completed = await tx.sellerOrder.updateMany({
        where: { id: existing.id, status: SellerOrderStatus.DELIVERED },
        data: {
          status: SellerOrderStatus.COMPLETED,
          completedAt: now,
        },
      });
      if (completed.count !== 1) {
        throw invalidTransition(
          `Trạng thái kiện hàng đã thay đổi, không thể hoàn tất (đang là ${statusLabel(existing.status)})`,
        );
      }
      const updated = await tx.sellerOrder.findUniqueOrThrow({
        where: { id: existing.id },
        select: ADMIN_SELLER_ORDER_SELECT,
      });

      // Cộng soldCount theo từng productId.
      const qtyByProduct = new Map<string, number>();
      for (const item of existing.items) {
        qtyByProduct.set(
          item.productId,
          (qtyByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
      for (const [productId, qty] of qtyByProduct.entries()) {
        if (qty > 0) {
          await tx.product.update({
            where: { id: productId },
            data: { soldCount: { increment: qty } },
          });
        }
      }

      const updatedStatuses = existing.order.sellerOrders.map((so) =>
        so.id === existing.id ? SellerOrderStatus.COMPLETED : so.status,
      );
      const nextOrderStatus = computeOrderStatus(
        existing.order.status,
        updatedStatuses,
      );
      if (nextOrderStatus !== existing.order.status) {
        await tx.order.updateMany({
          where: { id: existing.order.id, status: existing.order.status },
          data: { status: nextOrderStatus },
        });
      }

      // COD chuyển sang PAID khi mọi kiện không hủy đều đã giao hoặc hoàn tất.
      await settleCodPaymentIfFulfilled(
        tx,
        existing.order,
        updatedStatuses,
        now,
      );

      return {
        sellerOrder: updated,
        eventPayload: {
          orderId: existing.order.id,
          sellerOrderId: existing.id,
          sellerOrderCode: existing.code,
          customerId: existing.order.customerId,
          storeName: existing.store.name,
          status: SellerOrderStatus.COMPLETED,
        },
      };
    });

    this.events.emit(
      DomainEvent.SELLER_ORDER_STATUS_CHANGED,
      result.eventPayload,
    );
    return result.sellerOrder;
  }

  async listPayments(
    query: AdminPaymentsQueryDto,
  ): Promise<Paginated<AdminPaymentItemDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: ADMIN_PAYMENT_ITEM_SELECT,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return Paginated.of(rows.map(toAdminPaymentItem), page, limit, total);
  }

  /** Gửi yêu cầu hoàn tiền sang VNPay; kết quả nằm ở phần tử đầu của `refunds`. */
  async refundPaymentViaVnpay(
    adminId: string,
    paymentId: string,
    dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.refundViaVnpay(adminId, paymentId, dto.note);
    return this.getPaymentItem(paymentId);
  }

  async refundPayment(
    adminId: string,
    paymentId: string,
    dto: AdminRefundPaymentDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.confirmManualRefund(adminId, paymentId, dto.note);
    return this.getPaymentItem(paymentId);
  }

  async resolveRefund(
    paymentId: string,
    refundId: string,
    dto: AdminResolveRefundDto,
  ): Promise<AdminPaymentItemDto> {
    await this.refunds.resolvePendingRefund(
      paymentId,
      refundId,
      dto.succeeded,
      dto.note,
    );
    return this.getPaymentItem(paymentId);
  }

  private async getPaymentItem(
    paymentId: string,
  ): Promise<AdminPaymentItemDto> {
    return toAdminPaymentItem(
      await this.prisma.payment.findUniqueOrThrow({
        where: { id: paymentId },
        select: ADMIN_PAYMENT_ITEM_SELECT,
      }),
    );
  }

  // ===========================================================================
  // 14.5 THỐNG KÊ TOÀN SÀN
  // ===========================================================================

  async getOverviewStats(): Promise<AdminStatsOverviewDto> {
    const cached = await this.redis.getJson<AdminStatsOverviewDto>(
      ADMIN_STATS_OVERVIEW_CACHE_KEY,
    );
    if (cached) {
      return cached;
    }

    const [
      userCount,
      sellerCount,
      pendingSellerCount,
      productCount,
      orderCount,
      revenueAgg,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.seller.count({ where: { status: SellerStatus.APPROVED } }),
      this.prisma.seller.count({ where: { status: SellerStatus.PENDING } }),
      this.prisma.product.count({ where: { deletedAt: null } }),
      this.prisma.order.count(),
      this.prisma.sellerOrder.aggregate({
        where: { status: SellerOrderStatus.COMPLETED },
        _sum: { total: true, platformDiscount: true },
      }),
    ]);

    const overview: AdminStatsOverviewDto = {
      userCount,
      sellerCount,
      pendingSellerCount,
      productCount,
      orderCount,
      // Doanh thu của các shop: tiền khách trả cộng phần mã của sàn tài trợ.
      revenue:
        (revenueAgg._sum.total ?? 0) + (revenueAgg._sum.platformDiscount ?? 0),
    };

    await this.redis.setJson(
      ADMIN_STATS_OVERVIEW_CACHE_KEY,
      overview,
      ADMIN_STATS_OVERVIEW_TTL_SECONDS,
    );

    return overview;
  }

  async getDailyRevenue(
    query: AdminRevenueQueryDto,
  ): Promise<AdminDailyRevenueDto[]> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_STATS_DAYS,
      MAX_REVENUE_RANGE_DAYS,
    );

    const rows = await this.prisma.$queryRaw<
      Array<{
        date: string;
        revenue: bigint | number;
        order_count: bigint | number;
      }>
    >(Prisma.sql`
      SELECT
        to_char(completed_at AT TIME ZONE ${VN_TIME_ZONE}, 'YYYY-MM-DD') AS date,
        COALESCE(SUM(total + platform_discount), 0)::bigint AS revenue,
        COUNT(*)::bigint AS order_count
      FROM seller_orders
      WHERE status = 'COMPLETED'::"seller_order_status"
        AND completed_at >= ${fromDate}
        AND completed_at <= ${toDate}
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    return rows.map((row) => ({
      date: row.date,
      revenue: Number(row.revenue),
      orderCount: Number(row.order_count),
    }));
  }

  async getTopStores(
    query: AdminTopStoresQueryDto,
  ): Promise<AdminTopStoreDto[]> {
    const { fromDate, toDate } = resolveDateRange(
      query.from,
      query.to,
      DEFAULT_STATS_DAYS,
    );
    const limit = query.limit ?? 5;

    const rows = await this.prisma.$queryRaw<
      Array<{
        store_id: string;
        name: string;
        revenue: bigint | number;
        order_count: bigint | number;
      }>
    >(Prisma.sql`
      SELECT
        s.id AS store_id,
        s.name AS name,
        COALESCE(SUM(so.total + so.platform_discount), 0)::bigint AS revenue,
        COUNT(*)::bigint AS order_count
      FROM seller_orders so
      INNER JOIN stores s ON s.id = so.store_id
      WHERE so.status = 'COMPLETED'::"seller_order_status"
        AND so.completed_at >= ${fromDate}
        AND so.completed_at <= ${toDate}
      GROUP BY s.id, s.name
      ORDER BY revenue DESC, order_count DESC, s.id ASC
      LIMIT ${limit}
    `);

    return rows.map((row) => ({
      storeId: row.store_id,
      name: row.name,
      revenue: Number(row.revenue),
      orderCount: Number(row.order_count),
    }));
  }

  /** Khóa đơn tổng chứa seller order; seller order không tồn tại thì 404. */
  private async lockOrderOfSellerOrder(
    tx: Prisma.TransactionClient,
    sellerOrderId: string,
  ): Promise<void> {
    const ref = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      select: { orderId: true },
    });
    if (!ref) {
      throw orderNotFound();
    }
    await lockOrder(tx, ref.orderId);
  }
}

function toAdminUserItem(record: AdminUserRecord): AdminUserItemDto {
  return {
    id: record.id,
    email: record.email,
    fullName: record.fullName,
    phone: record.phone,
    avatarUrl: record.avatarUrl,
    status: record.status,
    roles: record.userRoles
      .map((ur) => ur.role.name as Role)
      .filter((r) => Object.values(Role).includes(r)),
    sellerStatus: record.seller?.status ?? null,
    createdAt: record.createdAt,
  };
}

/**
 * Tính lại trạng thái đơn tổng `orders.status` từ danh sách trạng thái các kiện `seller_orders`
 * theo đúng state machine docs/04_Database_Design.md mục 5.2.
 */
export function computeOrderStatus(
  currentStatus: OrderStatus,
  sellerOrderStatuses: SellerOrderStatus[],
): OrderStatus {
  if (sellerOrderStatuses.length === 0) {
    return currentStatus;
  }

  const allCancelled = sellerOrderStatuses.every(
    (s) => s === SellerOrderStatus.CANCELLED,
  );
  if (allCancelled) {
    return OrderStatus.CANCELLED;
  }

  const allTerminal = sellerOrderStatuses.every(
    (s) =>
      s === SellerOrderStatus.COMPLETED || s === SellerOrderStatus.CANCELLED,
  );
  const hasCompleted = sellerOrderStatuses.some(
    (s) => s === SellerOrderStatus.COMPLETED,
  );
  if (allTerminal && hasCompleted) {
    return OrderStatus.COMPLETED;
  }

  return currentStatus;
}

function userNotFound(): AppException {
  return new AppException(
    ErrorCode.USER_NOT_FOUND,
    'Không tìm thấy người dùng',
    HttpStatus.NOT_FOUND,
  );
}

function orderNotFound(): AppException {
  return new AppException(
    ErrorCode.ORDER_NOT_FOUND,
    'Không tìm thấy đơn hàng',
    HttpStatus.NOT_FOUND,
  );
}

function invalidTransition(message: string): AppException {
  return new AppException(
    ErrorCode.INVALID_STATUS_TRANSITION,
    message,
    HttpStatus.CONFLICT,
  );
}

export type { AdminSellerOrderRecord };
