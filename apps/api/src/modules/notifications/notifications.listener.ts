import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  DomainEvent,
  NotificationType,
  OrderCreatedEvent,
  PaymentExpiredEvent,
  PaymentFailedEvent,
  PaymentRefundedEvent,
  PaymentSucceededEvent,
  ProductPublishedEvent,
  SellerApprovedEvent,
  SellerOrderStatusChangedEvent,
  SellerRejectedEvent,
} from '../../common/events/domain-events';
import { FollowsService } from '../follows/follows.service';
import { NotificationsService } from './notifications.service';

const SELLER_ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'chờ xác nhận',
  CONFIRMED: 'đã được người bán xác nhận',
  SHIPPING: 'đang được giao đến bạn',
  DELIVERED: 'đã giao thành công',
  COMPLETED: 'đã hoàn tất',
  CANCELLED: 'đã bị hủy',
};

@Injectable()
export class NotificationsListener {
  private readonly logger = new Logger(NotificationsListener.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly follows: FollowsService,
  ) {}

  /** Báo cho mọi người theo dõi shop khi shop đăng bán sản phẩm mới, theo từng lô. */
  @OnEvent(DomainEvent.PRODUCT_PUBLISHED)
  async handleProductPublished(payload: ProductPublishedEvent): Promise<void> {
    try {
      for await (const userIds of this.follows.followerIdBatches(
        payload.storeId,
      )) {
        await this.notifications.createManySafe(
          userIds.map((userId) => ({
            userId,
            type: NotificationType.STORE_NEW_PRODUCT,
            title: `${payload.storeName} vừa đăng sản phẩm mới`,
            body: `Cửa hàng bạn theo dõi vừa mở bán "${payload.productName}".`,
            data: {
              productId: payload.productId,
              productSlug: payload.productSlug,
              storeId: payload.storeId,
              storeSlug: payload.storeSlug,
            },
          })),
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to notify followers of store ${payload.storeId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  @OnEvent(DomainEvent.SELLER_APPROVED)
  async handleSellerApproved(payload: SellerApprovedEvent): Promise<void> {
    await this.notifications.createSafe({
      userId: payload.userId,
      type: NotificationType.SELLER_APPROVED,
      title: 'Hồ sơ người bán đã được duyệt',
      body: 'Chúc mừng! Hồ sơ người bán của bạn đã được phê duyệt. Bạn có thể bắt đầu đăng sản phẩm và quản lý cửa hàng ngay bây giờ.',
      data: { sellerId: payload.sellerId },
    });
  }

  @OnEvent(DomainEvent.SELLER_REJECTED)
  async handleSellerRejected(payload: SellerRejectedEvent): Promise<void> {
    const reasonText = payload.reason?.trim()
      ? ` Lý do: ${payload.reason.trim()}`
      : '';
    await this.notifications.createSafe({
      userId: payload.userId,
      type: NotificationType.SELLER_REJECTED,
      title: 'Hồ sơ người bán chưa được duyệt',
      body: `Hồ sơ đăng ký người bán của bạn bị từ chối.${reasonText} Bạn có thể chỉnh sửa và gửi lại hồ sơ.`,
      data: {
        sellerId: payload.sellerId,
        reason: payload.reason ?? null,
      },
    });
  }

  @OnEvent(DomainEvent.ORDER_CREATED)
  async handleOrderCreated(payload: OrderCreatedEvent): Promise<void> {
    const items = payload.sellerOrders.map((so) => ({
      userId: so.sellerUserId,
      type: NotificationType.ORDER_NEW,
      title: `Bạn có đơn hàng mới #${so.code}`,
      body: `Cửa hàng của bạn vừa nhận được đơn hàng #${so.code} trị giá ${formatVnd(so.total)}. Vui lòng kiểm tra và xác nhận đơn.`,
      data: {
        orderId: payload.orderId,
        orderCode: payload.orderCode,
        sellerOrderId: so.sellerOrderId,
        sellerOrderCode: so.code,
        storeId: so.storeId,
        total: so.total,
      },
    }));
    await this.notifications.createManySafe(items);
  }

  @OnEvent(DomainEvent.SELLER_ORDER_STATUS_CHANGED)
  async handleSellerOrderStatusChanged(
    payload: SellerOrderStatusChangedEvent,
  ): Promise<void> {
    const statusLabel =
      SELLER_ORDER_STATUS_LABELS[payload.status] ??
      `chuyển sang trạng thái ${payload.status}`;
    const storePrefix = payload.storeName ? ` từ ${payload.storeName}` : '';
    const reasonSuffix =
      payload.status === 'CANCELLED' && payload.reason?.trim()
        ? ` Lý do: ${payload.reason.trim()}`
        : '';

    await this.notifications.createSafe({
      userId: payload.customerId,
      type: NotificationType.ORDER_STATUS_CHANGED,
      title: `Cập nhật đơn hàng #${payload.sellerOrderCode}`,
      body: `Kiện hàng #${payload.sellerOrderCode}${storePrefix} ${statusLabel}.${reasonSuffix}`,
      data: {
        orderId: payload.orderId,
        sellerOrderId: payload.sellerOrderId,
        sellerOrderCode: payload.sellerOrderCode,
        status: payload.status,
        reason: payload.reason ?? null,
      },
    });
  }

  @OnEvent(DomainEvent.PAYMENT_SUCCEEDED)
  async handlePaymentSucceeded(payload: PaymentSucceededEvent): Promise<void> {
    await this.notifications.createSafe({
      userId: payload.customerId,
      type: NotificationType.PAYMENT_SUCCEEDED,
      title: `Thanh toán thành công đơn #${payload.orderCode}`,
      body: `Giao dịch thanh toán ${formatVnd(payload.amount)} cho đơn hàng #${payload.orderCode} đã được xác nhận.`,
      data: {
        paymentId: payload.paymentId,
        orderId: payload.orderId,
        orderCode: payload.orderCode,
        amount: payload.amount,
      },
    });
  }

  @OnEvent(DomainEvent.PAYMENT_FAILED)
  async handlePaymentFailed(payload: PaymentFailedEvent): Promise<void> {
    const reasonSuffix = payload.reason?.trim()
      ? ` (${payload.reason.trim()})`
      : '';
    await this.notifications.createSafe({
      userId: payload.customerId,
      type: NotificationType.PAYMENT_FAILED,
      title: payload.refundPending
        ? `Khoản thanh toán đơn #${payload.orderCode} sẽ được hoàn lại`
        : `Thanh toán thất bại đơn #${payload.orderCode}`,
      body: payload.refundPending
        ? `Giao dịch cho đơn hàng #${payload.orderCode} được xác nhận sau khi đơn đã kết thúc${reasonSuffix}. Khoản tiền này sẽ được hoàn lại cho bạn, bộ phận hỗ trợ sẽ liên hệ nếu cần thêm thông tin.`
        : `Thanh toán cho đơn hàng #${payload.orderCode} không thành công${reasonSuffix}. Bạn có thể thử thanh toán lại trước khi hết hạn.`,
      data: {
        paymentId: payload.paymentId,
        orderId: payload.orderId,
        orderCode: payload.orderCode,
        reason: payload.reason ?? null,
        refundPending: payload.refundPending ?? false,
      },
    });
  }

  @OnEvent(DomainEvent.PAYMENT_EXPIRED)
  async handlePaymentExpired(payload: PaymentExpiredEvent): Promise<void> {
    await this.notifications.createSafe({
      userId: payload.customerId,
      type: NotificationType.PAYMENT_FAILED,
      title: `Đơn hàng #${payload.orderCode} đã hết hạn thanh toán`,
      body: `Đơn hàng #${payload.orderCode} đã bị hủy tự động do quá thời hạn thanh toán.`,
      data: {
        paymentId: payload.paymentId,
        orderId: payload.orderId,
        orderCode: payload.orderCode,
        expired: true,
      },
    });
  }

  @OnEvent(DomainEvent.PAYMENT_REFUNDED)
  async handlePaymentRefunded(payload: PaymentRefundedEvent): Promise<void> {
    const amount = formatVnd(payload.amount);
    await this.notifications.createSafe({
      userId: payload.customerId,
      type: NotificationType.PAYMENT_REFUNDED,
      title: `Đã hoàn ${amount} cho đơn #${payload.orderCode}`,
      body: payload.viaVnpay
        ? `Khoản ${amount} của đơn hàng #${payload.orderCode} đã được hoàn qua VNPay. Tiền về thẻ hoặc tài khoản bạn đã dùng để thanh toán sau vài ngày làm việc, tùy ngân hàng.`
        : `Khoản ${amount} của đơn hàng #${payload.orderCode} đã được hoàn lại cho bạn.`,
      data: {
        paymentId: payload.paymentId,
        orderId: payload.orderId,
        orderCode: payload.orderCode,
        amount: payload.amount,
      },
    });
  }
}

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`;
}
