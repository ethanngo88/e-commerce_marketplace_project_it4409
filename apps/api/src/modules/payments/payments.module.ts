import { Module } from '@nestjs/common';
import { CodProvider } from './cod.provider';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { VnpayProvider } from './vnpay.provider';

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, CodProvider, VnpayProvider],
  exports: [PaymentsService, VnpayProvider],
})
export class PaymentsModule {}
