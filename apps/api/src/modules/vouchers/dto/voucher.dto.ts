import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MAX_PAGE } from '../../../common/pagination/paginated';
import { IsOptionalNotNull } from '../../../common/validators/is-optional-not-null.decorator';
import {
  VoucherDiscountType,
  VoucherScope,
} from '../../../generated/prisma/client';

/** Mã viết hoa, 4–20 ký tự chữ hoặc số (khớp CHECK chk_vouchers_code_format). */
export const VOUCHER_CODE_PATTERN = /^[A-Z0-9]{4,20}$/;
/** Số tiền tối đa của một trường tiền trong voucher (VND). */
export const MAX_VOUCHER_MONEY = 100_000_000;
export const MIN_VOUCHER_MONEY = 1_000;
export const MAX_VOUCHER_USAGE_LIMIT = 1_000_000;
export const MAX_VOUCHER_PER_USER_LIMIT = 100;
/** Tối đa số mã trong một lần đặt hàng: 1 mã của sàn + 1 mã cho mỗi cửa hàng (tối đa 50). */
export const MAX_VOUCHER_CODES_PER_ORDER = 51;

export const VOUCHER_STATES = [
  'UPCOMING',
  'ONGOING',
  'USED_UP',
  'EXPIRED',
  'DISABLED',
] as const;
/** Trạng thái hiển thị, suy ra từ isActive, thời gian và số lượt đã dùng. */
export type VoucherState = (typeof VOUCHER_STATES)[number];

export function normalizeVoucherCode(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimOrUndefined(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseIntWithDefault(value: unknown, fallback: number): unknown {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return value;
}

/** `storeIds=a,b` hoặc `storeIds=a&storeIds=b` → mảng id không rỗng. */
function parseIdList(value: unknown): unknown {
  const raw: unknown[] = Array.isArray(value) ? value : [value];
  if (value === undefined || value === null || value === '') {
    return [];
  }
  return raw
    .flatMap((item) => (typeof item === 'string' ? item.split(',') : [item]))
    .map((item) => (typeof item === 'string' ? item.trim() : item))
    .filter((item) => item !== '');
}

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

export class CreateVoucherDto {
  @ApiProperty({
    example: 'GIAM50K',
    description:
      '4–20 ký tự A–Z hoặc 0–9, duy nhất trên toàn sàn; tự chuyển thành chữ hoa',
  })
  @Transform(({ value }: { value: unknown }) => normalizeVoucherCode(value))
  @IsString({ message: 'Mã giảm giá phải là chuỗi ký tự' })
  @Matches(VOUCHER_CODE_PATTERN, {
    message:
      'Mã giảm giá gồm 4–20 ký tự chữ không dấu (A–Z) hoặc số, không có khoảng trắng',
  })
  code!: string;

  @ApiProperty({ example: 'Giảm 50K cho đơn từ 300K', maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString({ message: 'Tên mã phải là chuỗi ký tự' })
  @MinLength(2, { message: 'Tên mã phải có ít nhất 2 ký tự' })
  @MaxLength(100, { message: 'Tên mã tối đa 100 ký tự' })
  name!: string;

  @ApiProperty({ enum: VoucherDiscountType })
  @IsEnum(VoucherDiscountType, {
    message: 'discountType phải là FIXED_AMOUNT, PERCENTAGE hoặc FREE_SHIPPING',
  })
  discountType!: VoucherDiscountType;

  @ApiPropertyOptional({
    description:
      'FIXED_AMOUNT: số tiền giảm (1.000–100.000.000đ). PERCENTAGE: phần trăm 1–100. FREE_SHIPPING: bỏ qua.',
  })
  @IsOptionalNotNull()
  @IsInt({ message: 'Giá trị giảm phải là số nguyên' })
  @Min(0, { message: 'Giá trị giảm không được âm' })
  @Max(MAX_VOUCHER_MONEY, { message: 'Giá trị giảm tối đa 100.000.000đ' })
  discountValue?: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Mức giảm tối đa (VND) cho PERCENTAGE và FREE_SHIPPING; null = không giới hạn. FIXED_AMOUNT bỏ qua.',
  })
  @IsOptional()
  @IsInt({ message: 'Mức giảm tối đa phải là số nguyên' })
  @Min(MIN_VOUCHER_MONEY, { message: 'Mức giảm tối đa tối thiểu 1.000đ' })
  @Max(MAX_VOUCHER_MONEY, { message: 'Mức giảm tối đa tối đa 100.000.000đ' })
  maxDiscount?: number | null;

  @ApiPropertyOptional({
    default: 0,
    description: 'Tạm tính tối thiểu (VND) để dùng mã',
  })
  @IsOptionalNotNull()
  @IsInt({ message: 'Giá trị đơn tối thiểu phải là số nguyên' })
  @Min(0, { message: 'Giá trị đơn tối thiểu không được âm' })
  @Max(MAX_VOUCHER_MONEY, {
    message: 'Giá trị đơn tối thiểu tối đa 100.000.000đ',
  })
  minOrderValue?: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Tổng số lượt dùng; null = không giới hạn',
  })
  @IsOptional()
  @IsInt({ message: 'Tổng lượt dùng phải là số nguyên' })
  @Min(1, { message: 'Tổng lượt dùng tối thiểu là 1' })
  @Max(MAX_VOUCHER_USAGE_LIMIT, { message: 'Tổng lượt dùng tối đa 1.000.000' })
  usageLimit?: number | null;

  @ApiPropertyOptional({
    default: 1,
    description: 'Số lượt mỗi khách được dùng',
  })
  @IsOptionalNotNull()
  @IsInt({ message: 'Lượt dùng mỗi khách phải là số nguyên' })
  @Min(1, { message: 'Lượt dùng mỗi khách tối thiểu là 1' })
  @Max(MAX_VOUCHER_PER_USER_LIMIT, {
    message: 'Lượt dùng mỗi khách tối đa 100',
  })
  perUserLimit?: number;

  @ApiProperty({ example: '2026-12-20T00:00:00.000Z' })
  @IsDateString(
    {},
    { message: 'startsAt phải là thời điểm hợp lệ theo định dạng ISO' },
  )
  startsAt!: string;

  @ApiProperty({ example: '2027-01-20T00:00:00.000Z' })
  @IsDateString(
    {},
    { message: 'endsAt phải là thời điểm hợp lệ theo định dạng ISO' },
  )
  endsAt!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptionalNotNull()
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;
}

/** Sửa voucher. Không đổi được mã; field nào không gửi thì giữ nguyên. */
export class UpdateVoucherDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptionalNotNull()
  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString({ message: 'Tên mã phải là chuỗi ký tự' })
  @MinLength(2, { message: 'Tên mã phải có ít nhất 2 ký tự' })
  @MaxLength(100, { message: 'Tên mã tối đa 100 ký tự' })
  name?: string;

  @ApiPropertyOptional({ enum: VoucherDiscountType })
  @IsOptionalNotNull()
  @IsEnum(VoucherDiscountType, {
    message: 'discountType phải là FIXED_AMOUNT, PERCENTAGE hoặc FREE_SHIPPING',
  })
  discountType?: VoucherDiscountType;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsInt({ message: 'Giá trị giảm phải là số nguyên' })
  @Min(0, { message: 'Giá trị giảm không được âm' })
  @Max(MAX_VOUCHER_MONEY, { message: 'Giá trị giảm tối đa 100.000.000đ' })
  discountValue?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt({ message: 'Mức giảm tối đa phải là số nguyên' })
  @Min(MIN_VOUCHER_MONEY, { message: 'Mức giảm tối đa tối thiểu 1.000đ' })
  @Max(MAX_VOUCHER_MONEY, { message: 'Mức giảm tối đa tối đa 100.000.000đ' })
  maxDiscount?: number | null;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsInt({ message: 'Giá trị đơn tối thiểu phải là số nguyên' })
  @Min(0, { message: 'Giá trị đơn tối thiểu không được âm' })
  @Max(MAX_VOUCHER_MONEY, {
    message: 'Giá trị đơn tối thiểu tối đa 100.000.000đ',
  })
  minOrderValue?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt({ message: 'Tổng lượt dùng phải là số nguyên' })
  @Min(1, { message: 'Tổng lượt dùng tối thiểu là 1' })
  @Max(MAX_VOUCHER_USAGE_LIMIT, { message: 'Tổng lượt dùng tối đa 1.000.000' })
  usageLimit?: number | null;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsInt({ message: 'Lượt dùng mỗi khách phải là số nguyên' })
  @Min(1, { message: 'Lượt dùng mỗi khách tối thiểu là 1' })
  @Max(MAX_VOUCHER_PER_USER_LIMIT, {
    message: 'Lượt dùng mỗi khách tối đa 100',
  })
  perUserLimit?: number;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsDateString(
    {},
    { message: 'startsAt phải là thời điểm hợp lệ theo định dạng ISO' },
  )
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsDateString(
    {},
    { message: 'endsAt phải là thời điểm hợp lệ theo định dạng ISO' },
  )
  endsAt?: string;

  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;
}

export class VoucherListQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 1))
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page phải lớn hơn hoặc bằng 1' })
  @Max(MAX_PAGE, { message: `page tối đa là ${MAX_PAGE}` })
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Transform(({ value }: { value: unknown }) => parseIntWithDefault(value, 20))
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit phải lớn hơn hoặc bằng 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  limit: number = 20;

  @ApiPropertyOptional({ description: 'Tìm theo mã hoặc tên' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOrUndefined(value))
  @IsString({ message: 'q phải là chuỗi ký tự' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  q?: string;

  @ApiPropertyOptional({ enum: VOUCHER_STATES })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOrUndefined(value))
  @IsIn(VOUCHER_STATES, {
    message: 'state phải là UPCOMING, ONGOING, USED_UP, EXPIRED hoặc DISABLED',
  })
  state?: VoucherState;
}

export class AvailableVouchersQueryDto {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Các cửa hàng có trong đơn (phân tách bằng dấu phẩy) để lấy kèm mã của shop',
  })
  @Transform(({ value }: { value: unknown }) => parseIdList(value))
  @IsArray({ message: 'storeIds phải là danh sách' })
  @ArrayMaxSize(50, { message: 'Tối đa 50 cửa hàng' })
  @IsUUID('4', { each: true, message: 'Mỗi storeId phải là UUID hợp lệ' })
  storeIds: string[] = [];
}

// ---------------------------------------------------------------------------
// Response
// ---------------------------------------------------------------------------

export class VoucherStoreDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;
}

export class VoucherDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty({ enum: VoucherScope })
  scope!: VoucherScope;

  @ApiPropertyOptional({ type: VoucherStoreDto, nullable: true })
  store!: VoucherStoreDto | null;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: VoucherDiscountType })
  discountType!: VoucherDiscountType;

  @ApiProperty()
  discountValue!: number;

  @ApiPropertyOptional({ nullable: true })
  maxDiscount!: number | null;

  @ApiProperty()
  minOrderValue!: number;

  @ApiPropertyOptional({ nullable: true })
  usageLimit!: number | null;

  @ApiProperty()
  perUserLimit!: number;

  @ApiProperty({ description: 'Số lượt đang được giữ bởi các đơn chưa hủy' })
  usedCount!: number;

  @ApiProperty()
  startsAt!: Date;

  @ApiProperty()
  endsAt!: Date;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ enum: VOUCHER_STATES })
  state!: VoucherState;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

/** Voucher khách dùng được ngay lúc này (đã lọc thời gian, lượt dùng, lượt của khách). */
export class AvailableVoucherDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: VoucherScope })
  scope!: VoucherScope;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  storeId!: string | null;

  @ApiProperty({ enum: VoucherDiscountType })
  discountType!: VoucherDiscountType;

  @ApiProperty()
  discountValue!: number;

  @ApiPropertyOptional({ nullable: true })
  maxDiscount!: number | null;

  @ApiProperty()
  minOrderValue!: number;

  @ApiProperty()
  endsAt!: Date;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Số lượt còn lại trên toàn sàn; null = không giới hạn',
  })
  remainingUses!: number | null;
}

/** Voucher đã áp vào đơn (preview / chi tiết đơn). */
export class AppliedVoucherDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: VoucherScope })
  scope!: VoucherScope;

  @ApiProperty({ enum: VoucherDiscountType })
  discountType!: VoucherDiscountType;

  @ApiProperty({ description: 'Số tiền được giảm' })
  amount!: number;
}
