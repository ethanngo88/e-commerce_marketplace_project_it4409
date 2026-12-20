import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { statusLabel } from '../../common/utils/status-label';
import {
  OrderStatus,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  QuerySellerOrdersDto,
  SellerOrderDto,
  SellerTargetOrderStatus,
  UpdateSellerOrderStatusDto,
} from './dto/order.dto';
import { invalidTransition, orderNotFound, orderNotPaid } from './order.errors';
import { SELLER_ORDER_SELECT, toSellerOrderDto } from './order.mapper';
import {
  assertCancellableByStaff,
  SellerOrderTransitionsService,
} from './seller-order-transitions.service';

/** Kiện hàng phải đang ở trạng thái nào thì Seller mới chuyển sang được trạng thái đích. */
const PREVIOUS_STATUS = {
  [SellerTargetOrderStatus.CONFIRMED]: SellerOrderStatus.PENDING,
  [SellerTargetOrderStatus.SHIPPING]: SellerOrderStatus.CONFIRMED,
  [SellerTargetOrderStatus.DELIVERED]: SellerOrderStatus.SHIPPING,
} as const;

/** Đơn hàng phía người bán (doc 05 mục 10.2). */
@Injectable()
export class SellerOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transitions: SellerOrderTransitionsService,
  ) {}

  async list(
    storeId: string,
    query: QuerySellerOrdersDto,
  ): Promise<Paginated<SellerOrderDto>> {
    const { page, limit } = query;

    const where: Prisma.SellerOrderWhereInput = {
      storeId,
      order: { status: { not: OrderStatus.PENDING_PAYMENT } },
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: 'insensitive' } },
              { order: { code: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.sellerOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: SELLER_ORDER_SELECT,
      }),
      this.prisma.sellerOrder.count({ where }),
    ]);

    return Paginated.of(rows.map(toSellerOrderDto), page, limit, total);
  }

  async getOne(
    storeId: string,
    sellerOrderId: string,
  ): Promise<SellerOrderDto> {
    const row = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, storeId },
      select: SELLER_ORDER_SELECT,
    });
    if (!row) {
      throw orderNotFound();
    }
    return toSellerOrderDto(row);
  }

  async updateStatus(
    storeId: string,
    sellerOrderId: string,
    dto: UpdateSellerOrderStatusDto,
  ): Promise<SellerOrderDto> {
    await this.transitions.run(
      { id: sellerOrderId, storeId },
      'SELLER',
      (sellerOrder) => {
        const target = dto.status;
        if (target === SellerTargetOrderStatus.CANCELLED) {
          assertCancellableByStaff(sellerOrder);
          return { status: target, reason: requireReason(dto.reason) };
        }

        if (sellerOrder.status !== PREVIOUS_STATUS[target]) {
          throw invalidTransition(
            `Không thể chuyển trạng thái từ ${statusLabel(sellerOrder.status)} sang ${statusLabel(target)}`,
          );
        }
        if (target === SellerTargetOrderStatus.CONFIRMED) {
          assertOrderPaid(sellerOrder.order.status);
        }
        return { status: target };
      },
    );
    return this.getOne(storeId, sellerOrderId);
  }
}

function assertOrderPaid(orderStatus: OrderStatus): void {
  if (orderStatus === OrderStatus.PENDING_PAYMENT) {
    throw orderNotPaid('Đơn hàng thanh toán trực tuyến chưa được thanh toán');
  }
  if (orderStatus !== OrderStatus.PROCESSING) {
    throw invalidTransition(
      `Không thể xác nhận đơn hàng đang ở trạng thái ${statusLabel(orderStatus)}`,
    );
  }
}

function requireReason(reason: string | undefined): string {
  const trimmed = reason?.trim();
  if (!trimmed) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      'Dữ liệu đầu vào không hợp lệ',
      HttpStatus.BAD_REQUEST,
      [{ field: 'reason', message: 'Lý do hủy đơn hàng là bắt buộc' }],
    );
  }
  return trimmed;
}
