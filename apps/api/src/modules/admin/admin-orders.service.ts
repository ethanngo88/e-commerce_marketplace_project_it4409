import { Injectable } from '@nestjs/common';
import { Paginated } from '../../common/pagination/paginated';
import { resolveDateRange } from '../../common/utils/date-range';
import { statusLabel } from '../../common/utils/status-label';
import { Prisma, SellerOrderStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { invalidTransition, orderNotFound } from '../orders/order.errors';
import {
  assertCancellableByStaff,
  SellerOrderTransitionsService,
} from '../orders/seller-order-transitions.service';
import {
  ADMIN_PAYMENT_SELECT,
  toAdminPaymentItem,
} from './admin-payments.service';
import { AdminCancelSellerOrderDto } from './dto/admin-action.dto';
import { AdminOrdersQueryDto } from './dto/admin-query.dto';
import {
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
  AdminSellerOrderDto,
} from './dto/admin-response.dto';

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

/** Đơn hàng toàn sàn (doc 05 mục 14.4). */
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transitions: SellerOrderTransitionsService,
  ) {}

  async listOrders(
    query: AdminOrdersQueryDto,
  ): Promise<Paginated<AdminOrderSummaryDto>> {
    const { page, limit } = query;

    let createdAtFilter: Prisma.DateTimeFilter | undefined;
    if (query.from || query.to) {
      const range = resolveDateRange(query.from, query.to);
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

  async cancelSellerOrder(
    sellerOrderId: string,
    dto: AdminCancelSellerOrderDto,
  ): Promise<AdminSellerOrderDto> {
    await this.transitions.run(
      { id: sellerOrderId },
      'ADMIN',
      (sellerOrder) => {
        assertCancellableByStaff(sellerOrder);
        return { status: SellerOrderStatus.CANCELLED, reason: dto.reason };
      },
    );
    return this.getSellerOrder(sellerOrderId);
  }

  /** Hoàn tất kiện hàng thay khách, khi khách nhận hàng mà không xác nhận. */
  async completeSellerOrder(
    sellerOrderId: string,
  ): Promise<AdminSellerOrderDto> {
    await this.transitions.run({ id: sellerOrderId }, 'ADMIN', ({ status }) => {
      if (status !== SellerOrderStatus.DELIVERED) {
        throw invalidTransition(
          `Chỉ có thể hoàn tất kiện hàng đang ở trạng thái "Đã giao" (hiện tại: ${statusLabel(status)})`,
        );
      }
      return { status: SellerOrderStatus.COMPLETED };
    });
    return this.getSellerOrder(sellerOrderId);
  }

  private getSellerOrder(sellerOrderId: string): Promise<AdminSellerOrderDto> {
    return this.prisma.sellerOrder.findUniqueOrThrow({
      where: { id: sellerOrderId },
      select: ADMIN_SELLER_ORDER_SELECT,
    });
  }
}
