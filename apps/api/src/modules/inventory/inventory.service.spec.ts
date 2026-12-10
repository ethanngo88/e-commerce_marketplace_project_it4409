import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { QueryInventoryDto } from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

describe('InventoryService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: InventoryService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new InventoryService(prisma);
  });

  describe('list', () => {
    it('should return paginated inventory items with search and lowStock filters', async () => {
      prisma.$queryRaw
        .mockResolvedValueOnce([{ total: 1n }] as never)
        .mockResolvedValueOnce([
          {
            variant_id: 'var-1',
            product_id: 'prod-1',
            product_name: 'Áo thun',
            variant_name: 'Đỏ / L',
            sku: 'AT-DO-L',
            quantity: 3,
            low_stock_threshold: 5,
          },
        ] as never);

      const query = Object.assign(new QueryInventoryDto(), {
        q: 'AT',
        lowStock: true,
        page: 1,
        limit: 10,
      });

      const result = await service.list('store-1', query);

      expect(result.data).toEqual([
        {
          variantId: 'var-1',
          productId: 'prod-1',
          productName: 'Áo thun',
          variantName: 'Đỏ / L',
          sku: 'AT-DO-L',
          quantity: 3,
          lowStockThreshold: 5,
        },
      ]);
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  describe('update', () => {
    it('should update inventory when variant belongs to store', async () => {
      const updatedAt = new Date('2026-12-01T10:00:00.000Z');
      prisma.productVariant.findFirst.mockResolvedValue({
        id: 'var-1',
      } as never);
      prisma.inventory.upsert.mockResolvedValue({
        variantId: 'var-1',
        quantity: 25,
        lowStockThreshold: 5,
        updatedAt,
      } as never);

      const result = await service.update('store-1', 'var-1', {
        quantity: 25,
      });

      expect(result).toEqual({
        variantId: 'var-1',
        quantity: 25,
        lowStockThreshold: 5,
        updatedAt,
      });
      expect(prisma.productVariant.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'var-1',
          product: { storeId: 'store-1', deletedAt: null },
        },
        select: { id: true },
      });
    });

    it('should throw 404 VARIANT_NOT_FOUND when variant belongs to another store or is missing', async () => {
      prisma.productVariant.findFirst.mockResolvedValue(null);

      await expect(
        service.update('store-1', 'var-other', { quantity: 10 }),
      ).rejects.toMatchObject({
        code: ErrorCode.VARIANT_NOT_FOUND,
        status: 404,
      });
      expect(prisma.inventory.upsert).not.toHaveBeenCalled();
    });
  });

  describe('decrease', () => {
    it('should succeed when affected row count is 1', async () => {
      prisma.$executeRaw.mockResolvedValue(1);

      await expect(
        service.decrease(prisma, 'var-1', 2),
      ).resolves.toBeUndefined();
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('should throw 409 INSUFFICIENT_STOCK with available stock when affected row count is 0', async () => {
      prisma.$executeRaw.mockResolvedValue(0);
      prisma.inventory.findUnique.mockResolvedValue({ quantity: 1 } as never);

      await expect(service.decrease(prisma, 'var-1', 5)).rejects.toMatchObject({
        code: ErrorCode.INSUFFICIENT_STOCK,
        status: 409,
        details: [{ variantId: 'var-1', requested: 5, available: 1 }],
      });
    });

    it('should reject non-positive or non-integer quantities', async () => {
      await expect(service.decrease(prisma, 'var-1', 0)).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        status: 400,
      });
      await expect(
        service.decrease(prisma, 'var-1', 1.5),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        status: 400,
      });
    });
  });

  describe('decreaseMany', () => {
    it('should aggregate quantities and update variants sorted ascending by variantId', async () => {
      const order: string[] = [];
      prisma.$executeRaw.mockImplementation((strings, ...values) => {
        // values[1] là variantId trong template: SET quantity = quantity - ${quantity} ... WHERE variant_id = ${variantId}::uuid
        order.push(String(values[1]));
        return Promise.resolve(1) as never;
      });

      await service.decreaseMany(prisma, [
        { variantId: 'var-c', quantity: 1 },
        { variantId: 'var-a', quantity: 2 },
        { variantId: 'var-c', quantity: 3 },
        { variantId: 'var-b', quantity: 1 },
      ]);

      expect(order).toEqual(['var-a', 'var-b', 'var-c']);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(3);
    });
  });

  describe('increase & increaseMany', () => {
    it('should increase stock atomically', async () => {
      prisma.$executeRaw.mockResolvedValue(1);

      await expect(
        service.increase(prisma, 'var-1', 3),
      ).resolves.toBeUndefined();
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('should aggregate and sort variantIds ascending in increaseMany', async () => {
      const order: string[] = [];
      prisma.$executeRaw.mockImplementation((strings, ...values) => {
        order.push(String(values[1]));
        return Promise.resolve(1) as never;
      });

      await service.increaseMany(prisma, [
        { variantId: 'var-z', quantity: 2 },
        { variantId: 'var-a', quantity: 1 },
        { variantId: 'var-z', quantity: 4 },
      ]);

      expect(order).toEqual(['var-a', 'var-z']);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    });
  });
});
