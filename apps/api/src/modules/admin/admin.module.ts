import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import { PaymentsModule } from '../payments/payments.module';
import { AdminAccountsService } from './admin-accounts.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminOrdersService } from './admin-orders.service';
import { AdminPaymentsService } from './admin-payments.service';
import { AdminReportsController } from './admin-reports.controller';
import { AdminReportsService } from './admin-reports.service';
import { AdminStatsService } from './admin-stats.service';
import { AdminController } from './admin.controller';

@Module({
  imports: [AuthModule, OrdersModule, PaymentsModule],
  controllers: [AdminController, AdminReportsController],
  providers: [
    AdminAccountsService,
    AdminModerationService,
    AdminOrdersService,
    AdminPaymentsService,
    AdminStatsService,
    AdminReportsService,
  ],
})
export class AdminModule {}
