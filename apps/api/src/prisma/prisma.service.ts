import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client';

/** Thời gian tối đa chờ mở một kết nối tới PostgreSQL. */
export const DB_CONNECTION_TIMEOUT_MS = 5_000;

/**
 * Giới hạn của transaction tương tác. Mặc định của Prisma là chờ kết nối 2 giây và chạy
 * tối đa 5 giây. Đặt hàng gửi khoảng 25 câu lệnh lần lượt, nên khi database ở xa
 * (Supabase khác khu vực, mỗi câu lệnh trễ 250ms) nó vượt 5 giây và trả về lỗi 500.
 */
export const DB_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 20_000 };

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly pool: Pool;

  constructor(configService: ConfigService) {
    const connectionString =
      configService.get<string>('DATABASE_URL') ?? process.env.DATABASE_URL;
    // Mặc định của pg là chờ kết nối vô hạn (connectionTimeoutMillis = 0). Prisma 7 dùng
    // driver adapter nên thời gian chờ do pool quyết định: không đặt thì API treo khi
    // database không phản hồi, thay vì báo lỗi.
    const pool = new Pool({
      connectionString,
      max: configService.get<number>('DATABASE_POOL_MAX', 10),
      connectionTimeoutMillis: DB_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
    });
    const adapter = new PrismaPg(pool);
    super({ adapter, transactionOptions: DB_TRANSACTION_OPTIONS });
    this.pool = pool;
  }

  async checkConnection(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.logger.warn(
        `Database health check failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    await this.pool.end();
  }
}
