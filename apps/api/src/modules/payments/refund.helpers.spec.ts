import {
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  SellerOrderStatus,
} from '../../generated/prisma/client';
import { findPaymentToRefund, summarizeRefund } from './refund.helpers';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 10, minute));

describe('refund helpers', () => {
  describe('findPaymentToRefund', () => {
    it('should pick the PAID payment, even next to an already refunded duplicate', () => {
      const paid = { id: 'b', status: PaymentStatus.PAID, paidAt: at(5) };
      expect(
        findPaymentToRefund([
          { id: 'a', status: PaymentStatus.REFUNDED, paidAt: at(1) },
          paid,
        ]),
      ).toBe(paid);
    });

    it('should reopen a REFUNDED payment when another package is cancelled', () => {
      const refunded = {
        id: 'a',
        status: PaymentStatus.REFUNDED,
        paidAt: at(1),
      };
      expect(findPaymentToRefund([refunded])).toBe(refunded);
    });

    it('should return nothing when no money was received or the refund is already pending', () => {
      expect(
        findPaymentToRefund([
          { id: 'a', status: PaymentStatus.PENDING, paidAt: null },
          { id: 'b', status: PaymentStatus.FAILED, paidAt: null },
        ]),
      ).toBeUndefined();
      expect(
        findPaymentToRefund([
          { id: 'a', status: PaymentStatus.REFUND_PENDING, paidAt: at(1) },
          { id: 'b', status: PaymentStatus.REFUNDED, paidAt: at(2) },
        ]),
      ).toBeUndefined();
    });
  });

  describe('summarizeRefund', () => {
    const sellerOrders = [
      { status: SellerOrderStatus.CANCELLED, total: 130_000 },
      { status: SellerOrderStatus.SHIPPING, total: 200_000 },
    ];
    const primary = {
      id: 'a',
      method: PaymentMethod.VNPAY,
      status: PaymentStatus.REFUND_PENDING,
      paidAt: at(1),
    };

    it('should owe only the cancelled packages, minus what was refunded', () => {
      const order = { sellerOrders, payments: [primary] };
      const payment = { ...primary, amount: 330_000, refunds: [], order };
      expect(summarizeRefund(payment)).toEqual({
        refundableAmount: 130_000,
        refundedAmount: 0,
        outstandingAmount: 130_000,
      });
      // Lần hoàn thất bại hay chưa rõ kết quả không được tính là đã hoàn.
      expect(
        summarizeRefund({
          ...payment,
          refunds: [
            { amount: 130_000, status: RefundStatus.FAILED },
            { amount: 130_000, status: RefundStatus.PENDING },
          ],
        }).outstandingAmount,
      ).toBe(130_000);
      expect(
        summarizeRefund({
          ...payment,
          refunds: [{ amount: 130_000, status: RefundStatus.SUCCEEDED }],
        }).outstandingAmount,
      ).toBe(0);
    });

    it('should owe a duplicate payment in full, whatever was cancelled', () => {
      const duplicate = {
        id: 'b',
        method: PaymentMethod.VNPAY,
        status: PaymentStatus.REFUND_PENDING,
        paidAt: at(2),
      };
      expect(
        summarizeRefund({
          ...duplicate,
          amount: 330_000,
          refunds: [],
          order: {
            sellerOrders,
            payments: [
              { ...primary, status: PaymentStatus.REFUND_PENDING },
              duplicate,
            ],
          },
        }).outstandingAmount,
      ).toBe(330_000);
    });

    it('should owe nothing for a COD order: cancelled packages were never paid', () => {
      const cod = {
        id: 'a',
        method: PaymentMethod.COD,
        status: PaymentStatus.PAID,
        paidAt: at(1),
      };
      expect(
        summarizeRefund({
          ...cod,
          amount: 330_000,
          refunds: [],
          order: { sellerOrders, payments: [cod] },
        }),
      ).toEqual({
        refundableAmount: 0,
        refundedAmount: 0,
        outstandingAmount: 0,
      });
    });

    it('should owe nothing for a payment that never received money', () => {
      const failed = {
        id: 'a',
        method: PaymentMethod.VNPAY,
        status: PaymentStatus.FAILED,
        paidAt: null,
      };
      expect(
        summarizeRefund({
          ...failed,
          amount: 330_000,
          refunds: [],
          order: { sellerOrders, payments: [failed] },
        }).outstandingAmount,
      ).toBe(0);
    });
  });
});
