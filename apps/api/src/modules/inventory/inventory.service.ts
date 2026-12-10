import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  InventoryItemDto,
  InventoryUpdateResponseDto,
  QueryInventoryDto,
  UpdateInventoryDto,
} from './dto/inventory.dto';

export interface StockAdjustmentItem {
  variantId: string;
  quantity: number;
}

/** Escape ký tự wildcard của PostgreSQL LIKE (`\`, `%`, `_`). */
function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Liệt kê tồn kho mọi biến thể thuộc cửa hàng (sản phẩm chưa xóa mềm).
   */
  async list(
    storeId: string,
    query: QueryInventoryDto,
  ): Promise<Paginated<InventoryItemDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;

    const conditions: Prisma.Sql[] = [
      Prisma.sql`p.store_id = ${storeId}::uuid`,
      Prisma.sql`p.deleted_at IS NULL`,
    ];

    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      conditions.push(
        Prisma.sql`(p.name ILIKE ${pattern} ESCAPE '\\' OR pv.name ILIKE ${pattern} ESCAPE '\\' OR pv.sku ILIKE ${pattern} ESCAPE '\\')`,
      );
    }

    if (query.lowStock === true) {
      conditions.push(Prisma.sql`inv.quantity <= inv.low_stock_threshold`);
    }

    const whereSql = Prisma.join(conditions, ' AND ');

    const [countRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: bigint | number }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total
        FROM product_variants pv
        INNER JOIN products p ON p.id = pv.product_id
        INNER JOIN inventory inv ON inv.variant_id = pv.id
        WHERE ${whereSql}
      `),
      this.prisma.$queryRaw<
        Array<{
          variant_id: string;
          product_id: string;
          product_name: string;
          variant_name: string;
          sku: string;
          quantity: number;
          low_stock_threshold: number;
        }>
      >(Prisma.sql`
        SELECT
          pv.id AS variant_id,
          p.id AS product_id,
          p.name AS product_name,
          pv.name AS variant_name,
          pv.sku AS sku,
          inv.quantity AS quantity,
          inv.low_stock_threshold AS low_stock_threshold
        FROM product_variants pv
        INNER JOIN products p ON p.id = pv.product_id
        INNER JOIN inventory inv ON inv.variant_id = pv.id
        WHERE ${whereSql}
        ORDER BY p.created_at DESC, pv.created_at ASC, pv.id ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    const items: InventoryItemDto[] = rows.map((row) => ({
      variantId: row.variant_id,
      productId: row.product_id,
      productName: row.product_name,
      variantName: row.variant_name,
      sku: row.sku,
      quantity: row.quantity,
      lowStockThreshold: row.low_stock_threshold,
    }));

    return Paginated.of(items, page, limit, total);
  }

  /**
   * Cập nhật tồn kho / ngưỡng cảnh báo cho biến thể thuộc cửa hàng của Seller.
   * Biến thể không tồn tại hoặc thuộc store khác → 404 VARIANT_NOT_FOUND.
   */
  async update(
    storeId: string,
    variantId: string,
    dto: UpdateInventoryDto,
  ): Promise<InventoryUpdateResponseDto> {
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        id: variantId,
        product: {
          storeId,
          deletedAt: null,
        },
      },
      select: { id: true },
    });

    if (!variant) {
      throw new AppException(
        ErrorCode.VARIANT_NOT_FOUND,
        'Không tìm thấy biến thể sản phẩm',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await this.prisma.inventory.upsert({
      where: { variantId },
      create: {
        variantId,
        quantity: dto.quantity ?? 0,
        lowStockThreshold: dto.lowStockThreshold ?? 5,
      },
      update: {
        ...(dto.quantity !== undefined ? { quantity: dto.quantity } : {}),
        ...(dto.lowStockThreshold !== undefined
          ? { lowStockThreshold: dto.lowStockThreshold }
          : {}),
      },
      select: {
        variantId: true,
        quantity: true,
        lowStockThreshold: true,
        updatedAt: true,
      },
    });

    return updated;
  }

  /**
   * Trừ tồn kho nguyên tử trong transaction (doc 03 mục 6.7):
   * UPDATE inventory SET quantity = quantity - :qty WHERE variant_id = :id AND quantity >= :qty.
   * Không có dòng nào bị ảnh hưởng → ném 409 INSUFFICIENT_STOCK kèm available hiện tại.
   */
  async decrease(
    tx: Prisma.TransactionClient,
    variantId: string,
    quantity: number,
  ): Promise<void> {
    assertPositiveQuantity(quantity);

    const affected = await tx.$executeRaw`
      UPDATE inventory
      SET quantity = quantity - ${quantity}, updated_at = NOW()
      WHERE variant_id = ${variantId}::uuid AND quantity >= ${quantity}
    `;

    if (affected === 0) {
      const row = await tx.inventory.findUnique({
        where: { variantId },
        select: { quantity: true },
      });
      throw new AppException(
        ErrorCode.INSUFFICIENT_STOCK,
        'Sản phẩm không đủ số lượng trong kho',
        HttpStatus.CONFLICT,
        [
          {
            variantId,
            requested: quantity,
            available: row?.quantity ?? 0,
          },
        ],
      );
    }
  }

  /**
   * Trừ tồn kho cho nhiều biến thể: gộp số lượng theo variantId và sắp xếp tăng dần
   * theo variantId trước khi UPDATE để tránh deadlock khi nhiều checkout chạy song song.
   */
  async decreaseMany(
    tx: Prisma.TransactionClient,
    items: StockAdjustmentItem[],
  ): Promise<void> {
    const grouped = aggregateSortedByVariant(items);
    for (const [variantId, quantity] of grouped) {
      await this.decrease(tx, variantId, quantity);
    }
  }

  /**
   * Hoàn tồn kho nguyên tử trong transaction khi hủy hoặc hết hạn thanh toán.
   */
  async increase(
    tx: Prisma.TransactionClient,
    variantId: string,
    quantity: number,
  ): Promise<void> {
    assertPositiveQuantity(quantity);

    await tx.$executeRaw`
      UPDATE inventory
      SET quantity = quantity + ${quantity}, updated_at = NOW()
      WHERE variant_id = ${variantId}::uuid
    `;
  }

  /**
   * Hoàn tồn kho cho nhiều biến thể theo thứ tự variantId tăng dần để tránh deadlock.
   */
  async increaseMany(
    tx: Prisma.TransactionClient,
    items: StockAdjustmentItem[],
  ): Promise<void> {
    const grouped = aggregateSortedByVariant(items);
    for (const [variantId, quantity] of grouped) {
      await this.increase(tx, variantId, quantity);
    }
  }
}

function assertPositiveQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      'Số lượng tồn kho điều chỉnh phải là số nguyên dương',
      HttpStatus.BAD_REQUEST,
    );
  }
}

function aggregateSortedByVariant(
  items: StockAdjustmentItem[],
): Array<[string, number]> {
  const byVariant = new Map<string, number>();
  for (const item of items) {
    assertPositiveQuantity(item.quantity);
    byVariant.set(
      item.variantId,
      (byVariant.get(item.variantId) ?? 0) + item.quantity,
    );
  }
  return [...byVariant.keys()]
    .sort()
    .map((variantId) => [variantId, byVariant.get(variantId)!]);
}
