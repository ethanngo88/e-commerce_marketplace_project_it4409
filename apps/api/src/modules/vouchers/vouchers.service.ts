import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { findIdsIgnoringAccents } from '../../common/utils/text-search';
import {
  Prisma,
  VoucherDiscountType,
  VoucherScope,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AvailableVoucherDto,
  CreateVoucherDto,
  MIN_VOUCHER_MONEY,
  UpdateVoucherDto,
  VoucherDto,
  VoucherListQueryDto,
  VoucherState,
} from './dto/voucher.dto';
import {
  AppliedVoucher,
  CheckoutVouchers,
  NO_VOUCHERS,
  voucherNotApplicable,
  VoucherTerms,
} from './voucher-pricing';

/** Ai đang quản lý voucher: Admin (mã của sàn) hoặc Seller (mã của cửa hàng mình). */
export type VoucherOwner =
  | { scope: typeof VoucherScope.PLATFORM }
  | { scope: typeof VoucherScope.SHOP; storeId: string };

type Db = Prisma.TransactionClient;

const VOUCHER_SELECT = {
  id: true,
  code: true,
  scope: true,
  storeId: true,
  name: true,
  discountType: true,
  discountValue: true,
  maxDiscount: true,
  minOrderValue: true,
  usageLimit: true,
  perUserLimit: true,
  usedCount: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  store: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.VoucherSelect;

type VoucherRecord = Prisma.VoucherGetPayload<{
  select: typeof VOUCHER_SELECT;
}>;

const MAX_AVAILABLE_VOUCHERS = 100;

@Injectable()
export class VouchersService {
  constructor(private readonly prisma: PrismaService) {}

  // ===========================================================================
  // QUẢN LÝ (Admin: PLATFORM, Seller: SHOP)
  // ===========================================================================

  async list(
    owner: VoucherOwner,
    query: VoucherListQueryDto,
    now = new Date(),
  ): Promise<Paginated<VoucherDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.VoucherWhereInput = {
      ...ownerWhere(owner),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: 'insensitive' } },
              { name: { contains: query.q, mode: 'insensitive' } },
              {
                id: {
                  in: await findIdsIgnoringAccents(this.prisma, query.q, {
                    from: Prisma.sql`vouchers v`,
                    id: Prisma.sql`v.id`,
                    createdAt: Prisma.sql`v.created_at`,
                    columns: [Prisma.sql`v.name`],
                  }),
                },
              },
            ],
          }
        : {}),
      ...(query.state ? this.stateWhere(query.state, now) : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.voucher.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: VOUCHER_SELECT,
      }),
      this.prisma.voucher.count({ where }),
    ]);

    return Paginated.of(
      rows.map((row) => toVoucherDto(row, now)),
      page,
      limit,
      total,
    );
  }

  async create(
    owner: VoucherOwner,
    dto: CreateVoucherDto,
    now = new Date(),
  ): Promise<VoucherDto> {
    const terms = normalizeTerms({
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      maxDiscount: dto.maxDiscount ?? null,
    });
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    assertPeriod(startsAt, endsAt, now, true);

    try {
      const created = await this.prisma.voucher.create({
        data: {
          code: dto.code,
          scope: owner.scope,
          storeId: owner.scope === VoucherScope.SHOP ? owner.storeId : null,
          name: dto.name,
          ...terms,
          minOrderValue: dto.minOrderValue ?? 0,
          usageLimit: dto.usageLimit ?? null,
          perUserLimit: dto.perUserLimit ?? 1,
          startsAt,
          endsAt,
          isActive: dto.isActive ?? true,
        },
        select: VOUCHER_SELECT,
      });
      return toVoucherDto(created, now);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new AppException(
          ErrorCode.VOUCHER_CODE_TAKEN,
          `Mã ${dto.code} đã được dùng cho một voucher khác`,
          HttpStatus.CONFLICT,
          { code: dto.code },
        );
      }
      throw error;
    }
  }

  async update(
    owner: VoucherOwner,
    voucherId: string,
    dto: UpdateVoucherDto,
    now = new Date(),
  ): Promise<VoucherDto> {
    return this.prisma.$transaction(async (tx) => {
      // Khóa dòng voucher: kiểm tra usageLimit ≥ usedCount không bị một đơn đang đặt chen vào.
      await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${voucherId}::uuid FOR UPDATE`;
      const existing = await tx.voucher.findFirst({
        where: { id: voucherId, ...ownerWhere(owner) },
        select: VOUCHER_SELECT,
      });
      if (!existing) {
        throw voucherNotFound();
      }

      const terms = normalizeTerms({
        discountType: dto.discountType ?? existing.discountType,
        discountValue: dto.discountValue ?? existing.discountValue,
        maxDiscount:
          dto.maxDiscount === undefined
            ? existing.maxDiscount
            : dto.maxDiscount,
      });
      const startsAt = dto.startsAt
        ? new Date(dto.startsAt)
        : existing.startsAt;
      const endsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
      assertPeriod(startsAt, endsAt, now, dto.endsAt !== undefined);

      const usageLimit =
        dto.usageLimit === undefined ? existing.usageLimit : dto.usageLimit;
      if (usageLimit !== null && usageLimit < existing.usedCount) {
        throw validationError(
          'usageLimit',
          `Tổng lượt dùng không được nhỏ hơn số lượt đã dùng (${existing.usedCount})`,
        );
      }

      const updated = await tx.voucher.update({
        where: { id: existing.id },
        data: {
          name: dto.name,
          ...terms,
          minOrderValue: dto.minOrderValue,
          usageLimit,
          perUserLimit: dto.perUserLimit,
          startsAt,
          endsAt,
          isActive: dto.isActive,
        },
        select: VOUCHER_SELECT,
      });
      return toVoucherDto(updated, now);
    });
  }

  /** Xóa voucher chưa từng được dùng. Mã đã nằm trong đơn hàng thì chỉ tắt được. */
  async remove(owner: VoucherOwner, voucherId: string): Promise<void> {
    const existing = await this.prisma.voucher.findFirst({
      where: { id: voucherId, ...ownerWhere(owner) },
      select: { id: true, _count: { select: { redemptions: true } } },
    });
    if (!existing) {
      throw voucherNotFound();
    }
    if (existing._count.redemptions > 0) {
      throw new AppException(
        ErrorCode.VOUCHER_IN_USE,
        'Mã đã được dùng trong đơn hàng nên không xóa được; hãy tắt mã thay vì xóa',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.voucher.delete({ where: { id: existing.id } });
  }

  // ===========================================================================
  // KHÁCH HÀNG
  // ===========================================================================

  /** Mã của sàn và mã của các cửa hàng trong đơn mà khách còn dùng được lúc này. */
  async listAvailable(
    userId: string,
    storeIds: string[],
    now = new Date(),
  ): Promise<AvailableVoucherDto[]> {
    const rows = await this.prisma.voucher.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gt: now },
        OR: [
          { scope: VoucherScope.PLATFORM },
          ...(storeIds.length > 0
            ? [{ scope: VoucherScope.SHOP, storeId: { in: storeIds } }]
            : []),
        ],
        AND: [this.hasUsesLeftWhere()],
      },
      orderBy: [{ scope: 'asc' }, { endsAt: 'asc' }, { code: 'asc' }],
      take: MAX_AVAILABLE_VOUCHERS,
      select: VOUCHER_SELECT,
    });

    const usedByUser = await this.countUserRedemptions(
      this.prisma,
      userId,
      rows.map((row) => row.id),
    );

    return rows
      .filter((row) => (usedByUser.get(row.id) ?? 0) < row.perUserLimit)
      .map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        scope: row.scope,
        storeId: row.storeId,
        discountType: row.discountType,
        discountValue: row.discountValue,
        maxDiscount: row.maxDiscount,
        minOrderValue: row.minOrderValue,
        endsAt: row.endsAt,
        remainingUses:
          row.usageLimit === null ? null : row.usageLimit - row.usedCount,
      }));
  }

  // ===========================================================================
  // CHECKOUT (OrdersService gọi, trong hoặc ngoài transaction đặt hàng)
  // ===========================================================================

  /**
   * Kiểm tra các mã khách nhập cho đơn gồm `storeIds` và trả điều khoản để tính tiền.
   * Thứ tự kiểm tra theo thứ tự mã khách gửi, nên lỗi trả về luôn là của mã đầu tiên sai.
   */
  async resolveForCheckout(
    db: Db,
    userId: string,
    codes: string[],
    storeIds: string[],
    now = new Date(),
  ): Promise<CheckoutVouchers> {
    const uniqueCodes = [...new Set(codes)];
    if (uniqueCodes.length === 0) {
      return NO_VOUCHERS;
    }

    const rows = await db.voucher.findMany({
      where: { code: { in: uniqueCodes } },
      select: VOUCHER_SELECT,
    });
    const byCode = new Map(rows.map((row) => [row.code, row]));
    const usedByUser = await this.countUserRedemptions(
      db,
      userId,
      rows.map((row) => row.id),
    );
    const inOrder = new Set(storeIds);

    let platform: VoucherTerms | null = null;
    const shop = new Map<string, VoucherTerms>();

    for (const code of uniqueCodes) {
      const row = byCode.get(code);
      if (!row) {
        throw new AppException(
          ErrorCode.VOUCHER_NOT_FOUND,
          `Mã giảm giá ${code} không tồn tại`,
          HttpStatus.NOT_FOUND,
          { code },
        );
      }
      assertRedeemable(row, now);
      if ((usedByUser.get(row.id) ?? 0) >= row.perUserLimit) {
        throw new AppException(
          ErrorCode.VOUCHER_USER_LIMIT_REACHED,
          `Bạn đã dùng hết lượt của mã ${code}`,
          HttpStatus.BAD_REQUEST,
          { code },
        );
      }

      const terms = toTerms(row);
      if (row.scope === VoucherScope.PLATFORM) {
        if (platform) {
          throw voucherNotApplicable(
            row,
            'Mỗi đơn chỉ dùng được 1 mã giảm giá của sàn',
          );
        }
        platform = terms;
        continue;
      }

      if (!row.storeId || !inOrder.has(row.storeId)) {
        throw voucherNotApplicable(
          row,
          `Mã ${code} chỉ áp dụng cho sản phẩm của cửa hàng ${row.store?.name ?? 'phát hành mã'}`,
        );
      }
      if (shop.has(row.storeId)) {
        throw voucherNotApplicable(
          row,
          `Mỗi cửa hàng chỉ dùng được 1 mã giảm giá${row.store ? ` (${row.store.name})` : ''}`,
        );
      }
      shop.set(row.storeId, terms);
    }

    return { platform, shop };
  }

  /**
   * Giữ một lượt dùng cho mỗi voucher đã áp vào đơn. Câu UPDATE có điều kiện nên hai đơn
   * đặt cùng lúc không vượt được usageLimit. Cập nhật theo thứ tự id để tránh deadlock.
   */
  async reserve(
    tx: Db,
    applied: AppliedVoucher[],
    now = new Date(),
  ): Promise<void> {
    const vouchers = [...applied]
      .map((a) => a.voucher)
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const voucher of vouchers) {
      const updated = await tx.$executeRaw`
        UPDATE vouchers
        SET used_count = used_count + 1, updated_at = ${now}
        WHERE id = ${voucher.id}::uuid
          AND is_active = true
          AND starts_at <= ${now}
          AND ends_at > ${now}
          AND (usage_limit IS NULL OR used_count < usage_limit)`;
      if (updated !== 1) {
        throw usageLimitReached(voucher.code);
      }
    }
  }

  private async countUserRedemptions(
    db: Db,
    userId: string,
    voucherIds: string[],
  ): Promise<Map<string, number>> {
    if (voucherIds.length === 0) {
      return new Map();
    }
    const groups = await db.voucherRedemption.groupBy({
      by: ['voucherId'],
      where: { userId, voucherId: { in: voucherIds }, releasedAt: null },
      _count: { _all: true },
    });
    return new Map(groups.map((g) => [g.voucherId, g._count._all]));
  }

  private hasUsesLeftWhere(): Prisma.VoucherWhereInput {
    return {
      OR: [
        { usageLimit: null },
        { usedCount: { lt: this.prisma.voucher.fields.usageLimit } },
      ],
    };
  }

  private stateWhere(state: VoucherState, now: Date): Prisma.VoucherWhereInput {
    switch (state) {
      case 'DISABLED':
        return { isActive: false };
      case 'EXPIRED':
        return { isActive: true, endsAt: { lte: now } };
      case 'UPCOMING':
        return { isActive: true, startsAt: { gt: now } };
      case 'USED_UP':
        return {
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
          usedCount: { gte: this.prisma.voucher.fields.usageLimit },
        };
      case 'ONGOING':
        return {
          isActive: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
          AND: [this.hasUsesLeftWhere()],
        };
    }
  }
}

// ---------------------------------------------------------------------------

function ownerWhere(owner: VoucherOwner): Prisma.VoucherWhereInput {
  return owner.scope === VoucherScope.SHOP
    ? { scope: VoucherScope.SHOP, storeId: owner.storeId }
    : { scope: VoucherScope.PLATFORM };
}

export function voucherState(
  voucher: Pick<
    VoucherRecord,
    'isActive' | 'startsAt' | 'endsAt' | 'usageLimit' | 'usedCount'
  >,
  now: Date,
): VoucherState {
  if (!voucher.isActive) {
    return 'DISABLED';
  }
  if (voucher.endsAt.getTime() <= now.getTime()) {
    return 'EXPIRED';
  }
  if (voucher.startsAt.getTime() > now.getTime()) {
    return 'UPCOMING';
  }
  if (voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) {
    return 'USED_UP';
  }
  return 'ONGOING';
}

function assertRedeemable(voucher: VoucherRecord, now: Date): void {
  const state = voucherState(voucher, now);
  if (state === 'USED_UP') {
    throw usageLimitReached(voucher.code);
  }
  if (state !== 'ONGOING') {
    const reason: Record<
      Exclude<VoucherState, 'ONGOING' | 'USED_UP'>,
      string
    > = {
      DISABLED: 'đã ngừng áp dụng',
      EXPIRED: 'đã hết hạn',
      UPCOMING: 'chưa đến thời gian áp dụng',
    };
    throw new AppException(
      ErrorCode.VOUCHER_UNAVAILABLE,
      `Mã ${voucher.code} ${reason[state]}`,
      HttpStatus.BAD_REQUEST,
      { code: voucher.code, state },
    );
  }
}

/**
 * Chuẩn hóa điều khoản theo loại giảm giá (khớp CHECK chk_vouchers_discount_value):
 * FIXED_AMOUNT không có mức giảm tối đa, FREE_SHIPPING có discountValue = 0.
 */
function normalizeTerms(input: {
  discountType: VoucherDiscountType;
  discountValue: number | undefined;
  maxDiscount: number | null;
}): Pick<VoucherRecord, 'discountType' | 'discountValue' | 'maxDiscount'> {
  switch (input.discountType) {
    case VoucherDiscountType.FIXED_AMOUNT:
      if (
        input.discountValue === undefined ||
        input.discountValue < MIN_VOUCHER_MONEY
      ) {
        throw validationError(
          'discountValue',
          'Mã giảm tiền cố định cần số tiền giảm từ 1.000đ',
        );
      }
      return {
        discountType: input.discountType,
        discountValue: input.discountValue,
        maxDiscount: null,
      };
    case VoucherDiscountType.PERCENTAGE:
      if (
        input.discountValue === undefined ||
        input.discountValue < 1 ||
        input.discountValue > 100
      ) {
        throw validationError(
          'discountValue',
          'Mã giảm theo phần trăm cần phần trăm giảm từ 1 đến 100',
        );
      }
      return {
        discountType: input.discountType,
        discountValue: input.discountValue,
        maxDiscount: input.maxDiscount,
      };
    case VoucherDiscountType.FREE_SHIPPING:
      return {
        discountType: input.discountType,
        discountValue: 0,
        maxDiscount: input.maxDiscount,
      };
  }
}

function assertPeriod(
  startsAt: Date,
  endsAt: Date,
  now: Date,
  checkEndsInFuture: boolean,
): void {
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw validationError(
      'endsAt',
      'Thời điểm kết thúc phải sau thời điểm bắt đầu',
    );
  }
  if (checkEndsInFuture && endsAt.getTime() <= now.getTime()) {
    throw validationError('endsAt', 'Thời điểm kết thúc phải ở tương lai');
  }
}

function toTerms(row: VoucherRecord): VoucherTerms {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    scope: row.scope,
    storeId: row.storeId,
    discountType: row.discountType,
    discountValue: row.discountValue,
    maxDiscount: row.maxDiscount,
    minOrderValue: row.minOrderValue,
  };
}

function toVoucherDto(row: VoucherRecord, now: Date): VoucherDto {
  return {
    id: row.id,
    code: row.code,
    scope: row.scope,
    store: row.store,
    name: row.name,
    discountType: row.discountType,
    discountValue: row.discountValue,
    maxDiscount: row.maxDiscount,
    minOrderValue: row.minOrderValue,
    usageLimit: row.usageLimit,
    perUserLimit: row.perUserLimit,
    usedCount: row.usedCount,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    isActive: row.isActive,
    state: voucherState(row, now),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function voucherNotFound(): AppException {
  return new AppException(
    ErrorCode.VOUCHER_NOT_FOUND,
    'Không tìm thấy mã giảm giá',
    HttpStatus.NOT_FOUND,
  );
}

function usageLimitReached(code: string): AppException {
  return new AppException(
    ErrorCode.VOUCHER_USAGE_LIMIT_REACHED,
    `Mã ${code} đã hết lượt sử dụng`,
    HttpStatus.BAD_REQUEST,
    { code },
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
