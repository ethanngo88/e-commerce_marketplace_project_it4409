import { Module } from '@nestjs/common';
import { AdminAuditLogsController } from './admin-audit-logs.controller';
import { AuditService } from './audit.service';

@Module({
  controllers: [AdminAuditLogsController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
