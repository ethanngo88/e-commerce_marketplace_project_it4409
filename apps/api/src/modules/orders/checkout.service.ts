import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  DomainEvent,
  OrderCreatedEvent,
} from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  Prisma,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentsService } from '../payments/payments.service';
import { VNPAY_MIN_AMOUNT } from '../payments/vnpay.provider';
import { UsersService } from '../users/users.service';
import {
  CheckoutVouchers,
  formatVnd,
  NO_VOUCHERS,
  priceOrder,
} from '../vouchers/voucher-pricing';
import { VouchersService } from '../vouchers/vouchers.service';
import {
  CHECKOUT_CART_ITEM_SELECT,
  generateOrderCode,
  groupCartItemsByStore,
  StoreGroup,
  toOrderPreviewDto,
  toPricingInput,
  validateCartItemsForOrder,
} from './checkout.helpers';
import {
  CreateOrderDto,
  CreateOrderResponseDto,
  OrderPreviewDto,
  PreviewOrderDto,
} from './dto/order.dto';
import { ORDER_DETAIL_SELECT, toOrderDetailDto } from './order.mapper';

/** Tổng trước giảm giá phải nhỏ hơn mức này để mọi cột tiền nằm trong kiểu INTEGER. */
const MAX_ORDER_TOTAL = 2_000_000_000;

/** Xem trước và đặt hàng từ giỏ (doc 05 mục 10.1). */
@Injectable()
export class CheckoutService {
  private readonly shippingFeePerStore: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly users: UsersService,
    private readonly events: EventEmitter2,
    private readonly vouchers: VouchersService,
    config: ConfigService,
  ) {
    this.shippingFeePerStore = config.get<number>(
      'SHIPPING_FEE_PER_SELLER_ORDER',
      30000,
    );
  }

  async preview(
    userId: string,
    dto: PreviewOrderDto,
  ): Promise<OrderPreviewDto> {
    const uniqueIds = [...new Set(dto.cartItemIds)];
    const cartItems = await this.prisma.cartItem.findMany({
      where: {
        id: { in: uniqueIds },
        cart: { userId },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: CHECKOUT_CART_ITEM_SELECT,
    });

    validateCartItemsForOrder(userId, uniqueIds, cartItems);

    const stockIssues: Array<{
      variantId: string;
      requested: number;
      available: number;
    }> = [];
    for (const item of cartItems) {
      const available = item.variant.inventory?.quantity ?? 0;
      if (item.quantity > available) {
        stockIssues.push({
          variantId: item.variant.id,
          requested: item.quantity,
          available,
        });
      }
    }
    if (stockIssues.length > 0) {
      throw new AppException(
        ErrorCode.INSUFFICIENT_STOCK,
        'Sản phẩm không đủ số lượng trong kho',
        HttpStatus.CONFLICT,
        stockIssues,
      );
    }

    const { groups } = groupCartItemsByStore(
      cartItems,
      this.shippingFeePerStore,
    );
    const vouchers = await this.resolveVouchers(
      this.prisma,
      userId,
      dto.voucherCodes,
      groups,
    );

    return toOrderPreviewDto(
      groups,
      priceOrder(toPricingInput(groups), vouchers),
    );
  }

  async create(
    userId: string,
    dto: CreateOrderDto,
    clientIp: string,
  ): Promise<CreateOrderResponseDto> {
    const uniqueIds = [...new Set(dto.cartItemIds)];

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Khóa giỏ hàng của user: hai lần bấm đặt hàng (hoặc hai tab) phải chạy lần lượt.
      // Lần sau đọc lại giỏ sau khi lần trước đã xóa item nên nhận CART_EMPTY,
      // thay vì tạo đơn thứ hai và trừ kho hai lần.
      await tx.$queryRaw`SELECT id FROM carts WHERE user_id = ${userId}::uuid FOR UPDATE`;

      const address = await this.users.findAddressForUser(
        userId,
        dto.addressId,
        tx,
      );
      const shippingAddress = [
        address.street,
        address.ward,
        address.district,
        address.province,
      ].join(', ');

      const cartItems = await tx.cartItem.findMany({
        where: {
          id: { in: uniqueIds },
          cart: { userId },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: CHECKOUT_CART_ITEM_SELECT,
      });

      validateCartItemsForOrder(userId, uniqueIds, cartItems);

      const { groups, sellerUserByStoreId, total } = groupCartItemsByStore(
        cartItems,
        this.shippingFeePerStore,
      );

      // Kiểm tra trên tổng trước giảm giá: mọi cột tiền của đơn đều nằm trong kiểu INTEGER.
      if (total >= MAX_ORDER_TOTAL) {
        throw new AppException(
          ErrorCode.ORDER_TOTAL_EXCEEDED,
          'Tổng giá trị đơn hàng phải nhỏ hơn 2 tỷ đồng',
          HttpStatus.BAD_REQUEST,
        );
      }

      const now = new Date();
      const vouchers = await this.resolveVouchers(
        tx,
        userId,
        dto.voucherCodes,
        groups,
        now,
      );
      const pricing = priceOrder(toPricingInput(groups), vouchers);

      if (
        dto.paymentMethod === PaymentMethod.VNPAY &&
        pricing.total < VNPAY_MIN_AMOUNT
      ) {
        throw new AppException(
          ErrorCode.PAYMENT_AMOUNT_TOO_LOW,
          `VNPay chỉ nhận giao dịch từ ${formatVnd(VNPAY_MIN_AMOUNT)}; đơn sau giảm giá còn ${formatVnd(pricing.total)}, vui lòng chọn thanh toán khi nhận hàng`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // Giữ lượt dùng voucher trong cùng transaction: đơn lỗi thì lượt được trả lại ngay.
      if (pricing.applied.length > 0) {
        await this.vouchers.reserve(tx, pricing.applied, now);
      }

      await this.inventory.decreaseMany(
        tx,
        cartItems.map((ci) => ({
          variantId: ci.variant.id,
          quantity: ci.quantity,
        })),
      );

      const orderCode = generateOrderCode();
      const initialOrderStatus =
        dto.paymentMethod === PaymentMethod.COD
          ? OrderStatus.PROCESSING
          : OrderStatus.PENDING_PAYMENT;

      const createdOrder = await tx.order.create({
        data: {
          code: orderCode,
          customerId: userId,
          status: initialOrderStatus,
          paymentMethod: dto.paymentMethod,
          shippingName: address.recipientName,
          shippingPhone: address.phone,
          shippingAddress,
          subtotal: pricing.subtotal,
          shippingFee: pricing.shippingFee,
          shopDiscount: pricing.shopDiscount,
          platformDiscount: pricing.platformDiscount,
          total: pricing.total,
          note: dto.note ?? null,
        },
        select: { id: true, code: true },
      });

      const createdSellerOrders: OrderCreatedEvent['sellerOrders'] = [];
      const sellerOrderIdByStore = new Map<string, string>();

      for (let idx = 0; idx < groups.length; idx++) {
        const group = groups[idx];
        const priced = pricing.groups[idx];
        const sellerOrderCode = `${orderCode}-${idx + 1}`;
        const createdSo = await tx.sellerOrder.create({
          data: {
            code: sellerOrderCode,
            orderId: createdOrder.id,
            storeId: group.store.id,
            status: SellerOrderStatus.PENDING,
            subtotal: priced.subtotal,
            shippingFee: priced.shippingFee,
            shopDiscount: priced.shopDiscount,
            platformDiscount: priced.platformDiscount,
            total: priced.total,
            items: {
              create: group.items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId,
                productName: item.productName,
                variantName: item.variantName,
                sku: item.sku,
                imageUrl: item.imageUrl,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                lineTotal: item.lineTotal,
              })),
            },
          },
          select: { id: true, code: true, storeId: true, total: true },
        });

        createdSellerOrders.push({
          sellerOrderId: createdSo.id,
          code: createdSo.code,
          storeId: createdSo.storeId,
          sellerUserId: sellerUserByStoreId.get(createdSo.storeId)!,
          total: createdSo.total,
        });
        sellerOrderIdByStore.set(createdSo.storeId, createdSo.id);
      }

      if (pricing.applied.length > 0) {
        await tx.voucherRedemption.createMany({
          data: pricing.applied.map((applied) => ({
            voucherId: applied.voucher.id,
            orderId: createdOrder.id,
            sellerOrderId: applied.storeId
              ? sellerOrderIdByStore.get(applied.storeId)!
              : null,
            userId,
            scope: applied.voucher.scope,
            code: applied.voucher.code,
            name: applied.voucher.name,
            discountType: applied.voucher.discountType,
            amount: applied.amount,
          })),
        });
      }

      const { paymentUrl } = await this.payments.createInitialPayment(tx, {
        orderId: createdOrder.id,
        orderCode: createdOrder.code,
        amount: pricing.total,
        method: dto.paymentMethod,
        clientIp,
      });

      const removed = await tx.cartItem.deleteMany({
        where: {
          id: { in: uniqueIds },
          cart: { userId },
        },
      });
      // Lớp bảo vệ thứ hai: item đã bị một request khác lấy mất thì hủy cả transaction
      // (kho vừa trừ được hoàn lại cùng lúc).
      if (removed.count !== uniqueIds.length) {
        throw new AppException(
          ErrorCode.CART_EMPTY,
          'Giỏ hàng trống hoặc có sản phẩm không còn trong giỏ',
          HttpStatus.BAD_REQUEST,
        );
      }

      const fullOrder = await tx.order.findUniqueOrThrow({
        where: { id: createdOrder.id },
        select: ORDER_DETAIL_SELECT,
      });

      return {
        order: toOrderDetailDto(fullOrder),
        paymentUrl,
        eventPayload: {
          orderId: createdOrder.id,
          orderCode: createdOrder.code,
          customerId: userId,
          awaitingPayment: dto.paymentMethod !== PaymentMethod.COD,
          sellerOrders: createdSellerOrders,
        } satisfies OrderCreatedEvent,
      };
    });

    this.events.emit(DomainEvent.ORDER_CREATED, txResult.eventPayload);

    return {
      order: txResult.order,
      paymentUrl: txResult.paymentUrl,
    };
  }

  /** Không gửi mã thì không đọc bảng voucher. */
  private resolveVouchers(
    db: Prisma.TransactionClient,
    userId: string,
    codes: string[] | undefined,
    groups: StoreGroup[],
    now = new Date(),
  ): Promise<CheckoutVouchers> {
    if (!codes || codes.length === 0) {
      return Promise.resolve(NO_VOUCHERS);
    }
    return this.vouchers.resolveForCheckout(
      db,
      userId,
      codes,
      groups.map((g) => g.store.id),
      now,
    );
  }
}
