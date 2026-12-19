import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { parseIntWithDefault } from '../../../common/pagination/page-query.dto';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';
import {
  ChatParticipant,
  SellerOrderStatus,
} from '../../../generated/prisma/client';

/** Độ dài tối đa của một tin nhắn (khớp CHECK chk_messages_body_length). */
export const MAX_MESSAGE_LENGTH = 2000;
/** Số ký tự của tin cuối lưu trong `conversations.last_message_preview`. */
export const MESSAGE_PREVIEW_LENGTH = 120;
export const DEFAULT_MESSAGE_PAGE_SIZE = 30;
export const MAX_MESSAGE_PAGE_SIZE = 100;

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

export class StartConversationDto {
  @ApiProperty({ format: 'uuid', description: 'Cửa hàng khách muốn nhắn tin' })
  @IsUUID(undefined, { message: 'storeId phải là UUID hợp lệ' })
  storeId!: string;
}

export class SendMessageDto {
  @ApiPropertyOptional({
    maxLength: MAX_MESSAGE_LENGTH,
    description:
      'Nội dung tin nhắn. Được để trống khi tin kèm thẻ sản phẩm hoặc đơn hàng.',
  })
  @IsOptionalNotNull()
  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString({ message: 'Nội dung tin nhắn phải là chuỗi' })
  @MaxLength(MAX_MESSAGE_LENGTH, {
    message: `Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự`,
  })
  body?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Gắn thẻ một sản phẩm đang bán của cửa hàng trong hội thoại',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'productId phải là UUID hợp lệ' })
  productId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Gắn thẻ một đơn hàng của khách có mua ở cửa hàng trong hội thoại (id của đơn tổng)',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'orderId phải là UUID hợp lệ' })
  orderId?: string;
}

export class MessageListQueryDto {
  @ApiPropertyOptional({
    description:
      'Lấy các tin cũ hơn mốc này (cuộn lên xem lịch sử). Dùng createdAt của tin cũ nhất đang có.',
    example: '2026-12-17T08:00:00.000Z',
  })
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'before phải là thời gian ISO 8601' })
  before?: string;

  @ApiPropertyOptional({
    description:
      'Lấy các tin mới hơn mốc này (polling). Dùng createdAt của tin mới nhất đang có.',
    example: '2026-12-17T08:00:00.000Z',
  })
  @IsOptional()
  @IsISO8601({ strict: true }, { message: 'after phải là thời gian ISO 8601' })
  after?: string;

  @ApiPropertyOptional({
    default: DEFAULT_MESSAGE_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_MESSAGE_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) =>
    parseIntWithDefault(value, DEFAULT_MESSAGE_PAGE_SIZE),
  )
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit phải lớn hơn hoặc bằng 1' })
  @Max(MAX_MESSAGE_PAGE_SIZE, {
    message: `limit tối đa là ${MAX_MESSAGE_PAGE_SIZE}`,
  })
  limit = DEFAULT_MESSAGE_PAGE_SIZE;
}

// ---------------------------------------------------------------------------
// Response
// ---------------------------------------------------------------------------

export class ChatStoreDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  logoUrl!: string | null;

  @ApiProperty({
    description:
      'false khi Seller không còn APPROVED: khách vẫn đọc được nhưng không gửi thêm tin',
  })
  isActive!: boolean;
}

export class ChatCustomerDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;
}

export class ConversationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: () => ChatStoreDto })
  store!: ChatStoreDto;

  @ApiProperty({ type: () => ChatCustomerDto })
  customer!: ChatCustomerDto;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastMessageAt!: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastMessagePreview!: string | null;

  @ApiProperty({ description: 'Số tin của bên kia mà người xem chưa đọc' })
  unreadCount!: number;

  @ApiProperty()
  createdAt!: Date;
}

export class MessageProductDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  thumbnailUrl!: string | null;

  @ApiProperty()
  minPrice!: number;

  @ApiProperty({ description: 'false khi sản phẩm đã ẩn, bị cấm hoặc bị xóa' })
  isAvailable!: boolean;
}

export class MessageOrderDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Id đơn tổng (trang đơn của khách)',
  })
  orderId!: string;

  @ApiProperty()
  orderCode!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Id phần đơn của cửa hàng (trang đơn của Seller)',
  })
  sellerOrderId!: string;

  @ApiProperty()
  sellerOrderCode!: string;

  @ApiProperty({ enum: SellerOrderStatus })
  status!: SellerOrderStatus;

  @ApiProperty({ description: 'Số tiền khách trả cho phần đơn của cửa hàng' })
  total!: number;

  @ApiProperty()
  createdAt!: Date;
}

export class MessageDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  conversationId!: string;

  @ApiProperty({ enum: ChatParticipant })
  senderRole!: ChatParticipant;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({ type: () => MessageProductDto, nullable: true })
  product!: MessageProductDto | null;

  @ApiPropertyOptional({ type: () => MessageOrderDto, nullable: true })
  order!: MessageOrderDto | null;

  @ApiProperty()
  createdAt!: Date;
}

export class MessagePageDto {
  @ApiProperty({ type: [MessageDto], description: 'Cũ trước, mới sau' })
  messages!: MessageDto[];

  @ApiProperty({
    description:
      'Còn tin cũ hơn chưa tải (chỉ có nghĩa khi không dùng `after`)',
  })
  hasMore!: boolean;
}

export class ChatUnreadCountDto {
  @ApiProperty({ example: 2, description: 'Số hội thoại có tin chưa đọc' })
  conversations!: number;

  @ApiProperty({ example: 5, description: 'Tổng số tin chưa đọc' })
  messages!: number;
}

export class MarkConversationReadDto {
  @ApiPropertyOptional({ type: Date, nullable: true })
  lastReadAt!: Date | null;
}
