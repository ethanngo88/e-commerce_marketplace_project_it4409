import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PaymentsModule } from '../payments/payments.module';
import { AdminReportsController } from './admin-reports.controller';
import { AdminReportsService } from './admin-reports.service';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [AdminController, AdminReportsController],
  providers: [AdminService, AdminReportsService],
  exports: [AdminService],
})
export class AdminModule {}
