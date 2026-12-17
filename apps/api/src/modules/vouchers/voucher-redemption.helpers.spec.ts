import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../../prisma/prisma.service';
import { releaseVoucherRedemptions } from './voucher-redemption.helpers';

describe('releaseVoucherRedemptions', () => {
  let prisma: DeepMockProxy<PrismaService>;
  const now = new Date('2026-12-17T08:00:00.000Z');

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$executeRaw.mockResolvedValue(1 as never);
  });

  it('should do nothing when no redemption belongs to a cancelled order or seller order', async () => {
    prisma.voucherRedemption.findMany.mockResolvedValue([]);

    await expect(
      releaseVoucherRedemptions(prisma, 'order-1', now),
    ).resolves.toBe(0);
    expect(prisma.voucherRedemption.updateMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('should only look at unreleased shop redemptions of cancelled seller orders and the platform one of a cancelled order', async () => {
    prisma.voucherRedemption.findMany.mockResolvedValue([]);

    await releaseVoucherRedemptions(prisma, 'order-1', now);

    expect(prisma.voucherRedemption.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          orderId: 'order-1',
          releasedAt: null,
          OR: [
            { scope: 'SHOP', sellerOrder: { status: 'CANCELLED' } },
            { scope: 'PLATFORM', order: { status: 'CANCELLED' } },
          ],
        },
        orderBy: { voucherId: 'asc' },
      }),
    );
  });

  it('should mark each redemption released and give the use back exactly once', async () => {
    prisma.voucherRedemption.findMany.mockResolvedValue([
      { id: 'r-1', voucherId: 'v-1' },
      { id: 'r-2', voucherId: 'v-2' },
    ] as never);
    // r-2 đã được một lần gọi khác trả lại trước đó.
    prisma.voucherRedemption.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    await expect(
      releaseVoucherRedemptions(prisma, 'order-1', now),
    ).resolves.toBe(1);
    expect(prisma.voucherRedemption.updateMany).toHaveBeenCalledWith({
      where: { id: 'r-1', releasedAt: null },
      data: { releasedAt: now },
    });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
