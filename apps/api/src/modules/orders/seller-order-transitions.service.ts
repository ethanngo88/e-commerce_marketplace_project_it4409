import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  DomainEvent,
  OrderActor,
  PaymentRefundRequiredEvent,
  SellerOrderStatusChangedEvent,
} from '../../common/events/domain-events';
import { statusLabel } from '../../common/utils/status-label';
import {
  OrderStatus,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { releaseVoucherRedemptions } from '../vouchers/voucher-redemption.helpers';
import {
  closePaymentsAfterCancel,
  computeOrderStatus,
  increaseSoldCounts,
  lockOrder,
  settleCodPaymentIfFulfilled,
} from './order-transaction.helpers';
import { invalidTransition, orderNotFound, orderNotPaid } from './order.errors';

const TRANSITION_SELECT = {
  id: true,
  code: true,
  status: true,
  store: { select: { name: true, seller: { select: { userId: true } } } },
  items: { select: { variantId: true, productId: true, quantity: true } },
  order: {
    select: {
      id: true,
      code: true,
      customerId: true,
      status: true,
      paymentMethod: true,
      sellerOrders: { select: { id: true, status: true } },
      payments: { select: { id: true, status: true, paidAt: true } },
    },
  },
} satisfies Prisma.SellerOrderSelect;

type LockedSellerOrder = Prisma.SellerOrderGetPayload<{
  select: typeof TRANSITION_SELECT;
}>;

/** Trạng thái đích; hủy thì phải có lý do để báo cho khách. */
export type SellerOrderChange =
  | { status: keyof Omit<typeof TIMESTAMP_COLUMN, 'CANCELLED'> }
  | { status: typeof SellerOrderStatus.CANCELLED; reason: string };

/** Cột ghi thời điểm kiện hàng chuyển sang từng trạng thái. */
const TIMESTAMP_COLUMN = {
  [SellerOrderStatus.CONFIRMED]: 'confirmedAt',
  [SellerOrderStatus.SHIPPING]: 'shippedAt',
  [SellerOrderStatus.DELIVERED]: 'deliveredAt',
  [SellerOrderStatus.COMPLETED]: 'completedAt',
  [SellerOrderStatus.CANCELLED]: 'cancelledAt',
} as const;

/**
 * Nơi duy nhất đổi trạng thái một kiện hàng (doc 04 mục 5). Khách, Seller và Admin chỉ
 * khác nhau ở điều kiện được phép; phần việc đi kèm (kho, lượt mua, trạng thái đơn, mã
 * giảm giá, thanh toán, thông báo) giống hệt nhau nên nằm cả ở đây.
 */
@Injectable()
export class SellerOrderTransitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * @param where kiện hàng cần đổi, kèm điều kiện chủ sở hữu; không khớp thì 404.
   * @param changedBy ai đang thao tác, để báo cho bên còn lại.
   * @param decide nhận kiện hàng đã khóa, trả về trạng thái mới hoặc ném lỗi nếu không
   *   được phép.
   */
  async run(
    where: Prisma.SellerOrderWhereInput,
    changedBy: OrderActor,
    decide: (sellerOrder: LockedSellerOrder) => SellerOrderChange,
  ): Promise<void> {
    const { event, refund } = await this.prisma.$transaction(async (tx) => {
      const ref = await tx.sellerOrder.findFirst({
        where,
        select: { orderId: true },
      });
      if (!ref) {
        throw orderNotFound();
      }
      // Khóa đơn rồi mới đọc trạng thái: hai thao tác cùng lúc thì chỉ một thao tác thắng,
      // kho và số lượng đã bán không bị cộng hai lần.
      await lockOrder(tx, ref.orderId);
      const sellerOrder = await tx.sellerOrder.findFirst({
        where,
        select: TRANSITION_SELECT,
      });
      if (!sellerOrder) {
        throw orderNotFound();
      }

      const change = decide(sellerOrder);
      const refundRequired = await this.apply(tx, sellerOrder, change);
      const { order } = sellerOrder;
      return {
        event: toEvent(sellerOrder, change, changedBy),
        refund: refundRequired
          ? ({
              orderId: order.id,
              orderCode: order.code,
            } satisfies PaymentRefundRequiredEvent)
          : null,
      };
    });

    this.events.emit(DomainEvent.SELLER_ORDER_STATUS_CHANGED, event);
    if (refund) {
      this.events.emit(DomainEvent.PAYMENT_REFUND_REQUIRED, refund);
    }
  }

  /** @returns `true` nếu phát sinh khoản cần hoàn cho khách. */
  private async apply(
    tx: Prisma.TransactionClient,
    sellerOrder: LockedSellerOrder,
    change: SellerOrderChange,
  ): Promise<boolean> {
    const { order } = sellerOrder;
    const now = new Date();

    const updated = await tx.sellerOrder.updateMany({
      where: { id: sellerOrder.id, status: sellerOrder.status },
      data: {
        status: change.status,
        [TIMESTAMP_COLUMN[change.status]]: now,
        ...(change.status === SellerOrderStatus.CANCELLED
          ? { cancelReason: change.reason }
          : {}),
      },
    });
    if (updated.count !== 1) {
      throw invalidTransition(
        'Trạng thái kiện hàng vừa thay đổi, vui lòng tải lại trang',
      );
    }

    const statuses = order.sellerOrders.map((so) =>
      so.id === sellerOrder.id ? change.status : so.status,
    );
    const orderStatus = computeOrderStatus(order.status, statuses);
    if (orderStatus !== order.status) {
      await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: orderStatus },
      });
    }

    if (change.status === SellerOrderStatus.COMPLETED) {
      await increaseSoldCounts(tx, sellerOrder.items);
    }
    let refundRequired = false;
    if (change.status === SellerOrderStatus.CANCELLED) {
      await this.inventory.increaseMany(tx, sellerOrder.items);
      await releaseVoucherRedemptions(tx, order.id, now);
      refundRequired = await closePaymentsAfterCancel(tx, order, orderStatus);
    }
    // Cả khi hủy: hủy kiện cuối cùng chưa giao có thể làm cả đơn hoàn tất.
    await settleCodPaymentIfFulfilled(tx, order, statuses, now);
    return refundRequired;
  }
}

/** Điều kiện hủy kiện hàng của Seller và Admin. */
export function assertCancellableByStaff({
  status,
  order,
}: LockedSellerOrder): void {
  if (
    status !== SellerOrderStatus.PENDING &&
    status !== SellerOrderStatus.CONFIRMED
  ) {
    throw invalidTransition(
      `Không thể hủy kiện hàng đang ở trạng thái ${statusLabel(status)}`,
    );
  }
  if (order.status === OrderStatus.PENDING_PAYMENT) {
    // Hủy ở đây sẽ hoàn kho trong khi khách vẫn đang thanh toán ở cổng.
    throw orderNotPaid(
      'Đơn hàng thanh toán trực tuyến chưa được thanh toán, chờ khách hủy hoặc hết hạn thanh toán',
    );
  }
}

function toEvent(
  sellerOrder: LockedSellerOrder,
  change: SellerOrderChange,
  changedBy: OrderActor,
): SellerOrderStatusChangedEvent {
  return {
    orderId: sellerOrder.order.id,
    sellerOrderId: sellerOrder.id,
    sellerOrderCode: sellerOrder.code,
    customerId: sellerOrder.order.customerId,
    storeName: sellerOrder.store.name,
    sellerUserId: sellerOrder.store.seller.userId,
    changedBy,
    ...change,
  };
}
