import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { DomainEvent } from '../../common/events/domain-events';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  SellerOrderStatus,
  SellerStatus,
  VoucherDiscountType,
  VoucherScope,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentsService } from '../payments/payments.service';
import { UsersService } from '../users/users.service';
import { VouchersService } from '../vouchers/vouchers.service';
import { CheckoutService } from './checkout.service';

describe('CheckoutService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let inventory: DeepMockProxy<InventoryService>;
  let payments: DeepMockProxy<PaymentsService>;
  let users: DeepMockProxy<UsersService>;
  let config: ConfigService;
  let events: DeepMockProxy<EventEmitter2>;
  let vouchers: DeepMockProxy<VouchersService>;
  let service: CheckoutService;

  const userId = 'user-1';
  const addressId = 'addr-1';

  const makeCartItem = (
    id: string,
    storeId: string,
    variantId: string,
    price: number,
    quantity: number,
    stock = 10,
    sellerUserId = `seller-${storeId}`,
  ) => ({
    id,
    quantity,
    variant: {
      id: variantId,
      sku: `SKU-${variantId}`,
      name: `Variant ${variantId}`,
      price,
      isActive: true,
      inventory: { quantity: stock },
      product: {
        id: `prod-${variantId}`,
        name: `Product ${variantId}`,
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        images: [{ url: `https://cdn.example.com/${variantId}.jpg` }],
        store: {
          id: storeId,
          name: `Store ${storeId}`,
          slug: `store-${storeId}`,
          seller: { userId: sellerUserId, status: SellerStatus.APPROVED },
        },
      },
    },
  });

  const makeOrderDetailRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'order-1',
    code: 'ORD-20261208-ABC123',
    status: OrderStatus.PROCESSING,
    paymentMethod: PaymentMethod.COD,
    shippingName: 'Nguyễn Văn A',
    shippingPhone: '0901234567',
    shippingAddress: '12 Tạ Quang Bửu, Bách Khoa, Hai Bà Trưng, Hà Nội',
    subtotal: 400000,
    shippingFee: 60000,
    shopDiscount: 0,
    platformDiscount: 0,
    total: 460000,
    note: null,
    createdAt: new Date('2026-12-08T08:00:00.000Z'),
    voucherRedemptions: [],
    payments: [
      {
        id: 'pay-1',
        status: PaymentStatus.PENDING,
        amount: 180000,
        expiresAt: null,
        paidAt: null,
        refunds: [],
      },
    ],
    sellerOrders: [
      {
        id: 'so-1',
        code: 'ORD-20261208-ABC123-1',
        status: SellerOrderStatus.PENDING,
        subtotal: 150000,
        shippingFee: 30000,
        shopDiscount: 0,
        platformDiscount: 0,
        total: 180000,
        cancelReason: null,
        confirmedAt: null,
        shippedAt: null,
        deliveredAt: null,
        completedAt: null,
        cancelledAt: null,
        store: { id: 'store-1', name: 'Store 1', slug: 'store-1' },
        items: [
          {
            id: 'oi-1',
            productId: 'prod-1',
            variantId: 'var-1',
            productName: 'Áo',
            variantName: 'Đỏ',
            sku: 'SKU-1',
            imageUrl: null,
            unitPrice: 150000,
            quantity: 1,
            lineTotal: 150000,
            review: null,
          },
        ],
      },
    ],
    ...overrides,
  });

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    inventory = mockDeep<InventoryService>();
    payments = mockDeep<PaymentsService>();
    users = mockDeep<UsersService>();
    events = mockDeep<EventEmitter2>();
    vouchers = mockDeep<VouchersService>();
    config = new ConfigService({ SHIPPING_FEE_PER_SELLER_ORDER: 30000 });

    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    prisma.$queryRaw.mockResolvedValue([{ id: 'order-1' }] as never);
    inventory.decreaseMany.mockResolvedValue(undefined);
    inventory.increaseMany.mockResolvedValue(undefined);
    // Đơn không có voucher: không có lượt nào để trả khi hủy.
    prisma.voucherRedemption.findMany.mockResolvedValue([]);

    service = new CheckoutService(
      prisma,
      inventory,
      payments,
      users,
      events,
      vouchers,
      config,
    );
  });

  describe('preview', () => {
    it('should group items by store and compute shipping & totals', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-b', 'var-2', 200000, 1),
        makeCartItem('ci-2', 'store-a', 'var-1', 150000, 2),
      ] as never);

      const res = await service.preview(userId, {
        cartItemIds: ['ci-1', 'ci-2'],
      });

      expect(res.groups).toHaveLength(2);
      expect(res.groups[0].store.id).toBe('store-a');
      expect(res.groups[0].subtotal).toBe(300000);
      expect(res.groups[0].shippingFee).toBe(30000);
      expect(res.groups[0].total).toBe(330000);
      expect(res.subtotal).toBe(500000);
      expect(res.shippingFee).toBe(60000);
      expect(res.total).toBe(560000);
    });

    it('should throw 400 CART_EMPTY when requested items are missing from cart', async () => {
      prisma.cartItem.findMany.mockResolvedValue([] as never);

      await expect(
        service.preview(userId, { cartItemIds: ['ci-1'] }),
      ).rejects.toMatchObject({
        code: ErrorCode.CART_EMPTY,
        status: 400,
      });
    });

    it('should throw 409 INSUFFICIENT_STOCK when preview item exceeds stock', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-a', 'var-1', 150000, 5, 2),
      ] as never);

      await expect(
        service.preview(userId, { cartItemIds: ['ci-1'] }),
      ).rejects.toMatchObject({
        code: ErrorCode.INSUFFICIENT_STOCK,
        status: 409,
        details: [{ variantId: 'var-1', requested: 5, available: 2 }],
      });
    });
  });

  describe('create', () => {
    const setupAddress = () => {
      users.findAddressForUser.mockResolvedValue({
        id: addressId,
        recipientName: 'Nguyễn Văn A',
        phone: '0901234567',
        province: 'Hà Nội',
        district: 'Hai Bà Trưng',
        ward: 'Bách Khoa',
        street: '12 Tạ Quang Bửu',
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    };

    it('should create 1 Order and 2 SellerOrders for 2-store cart, decrease inventory, clear cart, and emit ORDER_CREATED', async () => {
      setupAddress();
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-1', 'var-1', 150000, 2),
        makeCartItem('ci-2', 'store-2', 'var-2', 250000, 1),
      ] as never);
      prisma.order.create.mockResolvedValue({
        id: 'order-1',
        code: 'ORD-20261208-ABC123',
      } as never);
      prisma.sellerOrder.create
        .mockResolvedValueOnce({
          id: 'so-1',
          code: 'ORD-20261208-ABC123-1',
          storeId: 'store-1',
          total: 330000,
        } as never)
        .mockResolvedValueOnce({
          id: 'so-2',
          code: 'ORD-20261208-ABC123-2',
          storeId: 'store-2',
          total: 280000,
        } as never);
      payments.createInitialPayment.mockResolvedValue({
        payment: {
          id: 'pay-1',
          orderId: 'order-1',
          method: PaymentMethod.COD,
          amount: 610000,
          status: PaymentStatus.PENDING,
          providerTxnId: null,
          expiresAt: null,
          paidAt: null,
          createdAt: new Date(),
        },
        paymentUrl: null,
      });
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 2 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(
        makeOrderDetailRow({
          subtotal: 550000,
          shippingFee: 60000,
          total: 610000,
        }) as never,
      );

      const res = await service.create(
        userId,
        {
          cartItemIds: ['ci-1', 'ci-2'],
          addressId,
          paymentMethod: PaymentMethod.COD,
          note: 'Giao nhanh',
        },
        '127.0.0.1',
      );

      expect(res.paymentUrl).toBeNull();
      expect(inventory.decreaseMany).toHaveBeenCalledWith(prisma, [
        { variantId: 'var-1', quantity: 2 },
        { variantId: 'var-2', quantity: 1 },
      ]);
      expect(prisma.sellerOrder.create).toHaveBeenCalledTimes(2);
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['ci-1', 'ci-2'] }, cart: { userId } },
      });
      expect(events.emit).toHaveBeenCalledWith(
        DomainEvent.ORDER_CREATED,
        expect.objectContaining({
          orderId: 'order-1',
          customerId: userId,
          sellerOrders: expect.arrayContaining([
            expect.objectContaining({
              sellerOrderId: 'so-1',
              sellerUserId: 'seller-store-1',
            }),
            expect.objectContaining({
              sellerOrderId: 'so-2',
              sellerUserId: 'seller-store-2',
            }),
          ]),
        }),
      );
    });

    it('should lock the cart and roll back with CART_EMPTY when a concurrent checkout already took the items', async () => {
      setupAddress();
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-1', 'var-1', 150000, 2),
        makeCartItem('ci-2', 'store-2', 'var-2', 250000, 1),
      ] as never);
      prisma.order.create.mockResolvedValue({
        id: 'order-1',
        code: 'ORD-20261208-ABC123',
      } as never);
      prisma.sellerOrder.create.mockResolvedValue({
        id: 'so-1',
        code: 'ORD-20261208-ABC123-1',
        storeId: 'store-1',
        total: 330000,
      } as never);
      payments.createInitialPayment.mockResolvedValue({
        payment: {} as never,
        paymentUrl: null,
      });
      // Request kia đã đặt hàng và xóa mất 1 trong 2 item.
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 1 });

      await expect(
        service.create(
          userId,
          {
            cartItemIds: ['ci-1', 'ci-2'],
            addressId,
            paymentMethod: PaymentMethod.COD,
          },
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({ code: ErrorCode.CART_EMPTY, status: 400 });
      // Khóa giỏ hàng là lệnh đầu tiên của transaction.
      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.cartItem.findMany.mock.invocationCallOrder[0],
      );
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('should reject foreign address with 404 ADDRESS_NOT_FOUND', async () => {
      users.findAddressForUser.mockRejectedValue(
        new AppException(
          ErrorCode.ADDRESS_NOT_FOUND,
          'Không tìm thấy địa chỉ',
          404,
        ),
      );

      await expect(
        service.create(
          userId,
          {
            cartItemIds: ['ci-1'],
            addressId: 'foreign-addr',
            paymentMethod: PaymentMethod.COD,
          },
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.ADDRESS_NOT_FOUND,
        status: 404,
      });
    });

    it('should reject order when total >= 2_000_000_000 without locking or decreasing inventory', async () => {
      setupAddress();
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-1', 'var-1', 1_000_000_000, 2),
      ] as never);

      await expect(
        service.create(
          userId,
          {
            cartItemIds: ['ci-1'],
            addressId,
            paymentMethod: PaymentMethod.COD,
          },
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.ORDER_TOTAL_EXCEEDED,
        status: 400,
      });
      expect(inventory.decreaseMany).not.toHaveBeenCalled();
    });

    it('should reject unavailable items with 400 ITEMS_NOT_AVAILABLE', async () => {
      setupAddress();
      const item = makeCartItem('ci-1', 'store-1', 'var-1', 150000, 1);
      item.variant.isActive = false;
      prisma.cartItem.findMany.mockResolvedValue([item] as never);

      await expect(
        service.create(
          userId,
          {
            cartItemIds: ['ci-1'],
            addressId,
            paymentMethod: PaymentMethod.COD,
          },
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.ITEMS_NOT_AVAILABLE,
        status: 400,
      });
    });
  });

  describe('vouchers at checkout', () => {
    const platformTerms = {
      id: 'v-platform',
      code: 'SAN10',
      name: 'Sàn giảm 10%',
      scope: VoucherScope.PLATFORM,
      storeId: null,
      discountType: VoucherDiscountType.PERCENTAGE,
      discountValue: 10,
      maxDiscount: null,
      minOrderValue: 0,
    };
    const shopTerms = {
      id: 'v-shop',
      code: 'SHOP50K',
      name: 'Shop giảm 50K',
      scope: VoucherScope.SHOP,
      storeId: 'store-1',
      discountType: VoucherDiscountType.FIXED_AMOUNT,
      discountValue: 50000,
      maxDiscount: null,
      minOrderValue: 0,
    };
    const cart = () => [
      makeCartItem('ci-1', 'store-1', 'var-1', 150000, 2),
      makeCartItem('ci-2', 'store-2', 'var-2', 250000, 1),
    ];

    const setupCreate = () => {
      users.findAddressForUser.mockResolvedValue({
        id: addressId,
        recipientName: 'Nguyễn Văn A',
        phone: '0901234567',
        province: 'Hà Nội',
        district: 'Hai Bà Trưng',
        ward: 'Bách Khoa',
        street: '12 Tạ Quang Bửu',
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      prisma.cartItem.findMany.mockResolvedValue(cart() as never);
      prisma.order.create.mockResolvedValue({
        id: 'order-1',
        code: 'ORD-20261208-ABC123',
      } as never);
      prisma.sellerOrder.create
        .mockResolvedValueOnce({
          id: 'so-1',
          code: 'ORD-20261208-ABC123-1',
          storeId: 'store-1',
          total: 255000,
        } as never)
        .mockResolvedValueOnce({
          id: 'so-2',
          code: 'ORD-20261208-ABC123-2',
          storeId: 'store-2',
          total: 255000,
        } as never);
      payments.createInitialPayment.mockResolvedValue({
        payment: {} as never,
        paymentUrl: null,
      });
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 2 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(
        makeOrderDetailRow() as never,
      );
    };

    it('should not touch vouchers when no code is sent', async () => {
      prisma.cartItem.findMany.mockResolvedValue(cart() as never);

      const res = await service.preview(userId, {
        cartItemIds: ['ci-1', 'ci-2'],
      });

      expect(vouchers.resolveForCheckout).not.toHaveBeenCalled();
      expect(res).toMatchObject({
        shopDiscount: 0,
        platformDiscount: 0,
        total: 610000,
        platformVoucher: null,
      });
      expect(res.groups.map((g) => g.shopVoucher)).toEqual([null, null]);
    });

    it('should price the preview with shop and platform vouchers', async () => {
      prisma.cartItem.findMany.mockResolvedValue(cart() as never);
      vouchers.resolveForCheckout.mockResolvedValue({
        platform: platformTerms,
        shop: new Map([['store-1', shopTerms]]),
      });

      const res = await service.preview(userId, {
        cartItemIds: ['ci-1', 'ci-2'],
        voucherCodes: ['SAN10', 'SHOP50K'],
      });

      expect(vouchers.resolveForCheckout).toHaveBeenCalledWith(
        prisma,
        userId,
        ['SAN10', 'SHOP50K'],
        ['store-1', 'store-2'],
        expect.any(Date),
      );
      // Shop 1: 300.000 - 50.000 = 250.000; shop 2: 250.000 → sàn 10% = 50.000 chia 25.000/25.000.
      expect(res.groups[0]).toMatchObject({
        shopDiscount: 50000,
        platformDiscount: 25000,
        total: 255000,
        shopVoucher: { code: 'SHOP50K', amount: 50000 },
      });
      expect(res.groups[1]).toMatchObject({
        shopDiscount: 0,
        platformDiscount: 25000,
        total: 255000,
        shopVoucher: null,
      });
      expect(res).toMatchObject({
        subtotal: 550000,
        shippingFee: 60000,
        shopDiscount: 50000,
        platformDiscount: 50000,
        total: 510000,
        platformVoucher: { code: 'SAN10', scope: 'PLATFORM', amount: 50000 },
      });
    });

    it('should store discounts, reserve uses, record redemptions and charge the discounted total', async () => {
      setupCreate();
      vouchers.resolveForCheckout.mockResolvedValue({
        platform: platformTerms,
        shop: new Map([['store-1', shopTerms]]),
      });

      await service.create(
        userId,
        {
          cartItemIds: ['ci-1', 'ci-2'],
          addressId,
          paymentMethod: PaymentMethod.COD,
          voucherCodes: ['SAN10', 'SHOP50K'],
        },
        '127.0.0.1',
      );

      expect(vouchers.resolveForCheckout).toHaveBeenCalledWith(
        prisma,
        userId,
        ['SAN10', 'SHOP50K'],
        ['store-1', 'store-2'],
        expect.any(Date),
      );
      expect(vouchers.reserve).toHaveBeenCalledWith(
        prisma,
        [
          expect.objectContaining({ voucher: shopTerms, amount: 50000 }),
          expect.objectContaining({ voucher: platformTerms, amount: 50000 }),
        ],
        expect.any(Date),
      );
      expect(prisma.order.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subtotal: 550000,
            shippingFee: 60000,
            shopDiscount: 50000,
            platformDiscount: 50000,
            total: 510000,
          }),
        }),
      );
      expect(prisma.sellerOrder.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({
            storeId: 'store-1',
            shopDiscount: 50000,
            platformDiscount: 25000,
            total: 255000,
          }),
        }),
      );
      expect(prisma.voucherRedemption.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            voucherId: 'v-shop',
            orderId: 'order-1',
            sellerOrderId: 'so-1',
            userId,
            scope: VoucherScope.SHOP,
            amount: 50000,
          }),
          expect.objectContaining({
            voucherId: 'v-platform',
            sellerOrderId: null,
            scope: VoucherScope.PLATFORM,
            amount: 50000,
          }),
        ],
      });
      expect(payments.createInitialPayment).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ amount: 510000 }),
      );
    });

    it('should refuse VNPay below the gateway minimum before reserving vouchers or stock', async () => {
      setupCreate();
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem('ci-1', 'store-1', 'var-1', 20000, 1),
      ] as never);
      vouchers.resolveForCheckout.mockResolvedValue({
        platform: {
          ...platformTerms,
          discountType: VoucherDiscountType.FREE_SHIPPING,
          discountValue: 0,
        },
        shop: new Map([['store-1', { ...shopTerms, discountValue: 20000 }]]),
      });

      await expect(
        service.create(
          userId,
          {
            cartItemIds: ['ci-1'],
            addressId,
            paymentMethod: PaymentMethod.VNPAY,
            voucherCodes: ['SAN10', 'SHOP50K'],
          },
          '127.0.0.1',
        ),
      ).rejects.toMatchObject({
        code: ErrorCode.PAYMENT_AMOUNT_TOO_LOW,
        status: 400,
      });
      expect(vouchers.reserve).not.toHaveBeenCalled();
      expect(inventory.decreaseMany).not.toHaveBeenCalled();
      expect(prisma.order.create).not.toHaveBeenCalled();
    });
  });
});
