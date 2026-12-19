import { Module } from '@nestjs/common';
import { CodProvider } from './cod.provider';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';
import { VnpayProvider } from './vnpay.provider';

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, RefundsService, CodProvider, VnpayProvider],
  exports: [PaymentsService, RefundsService, VnpayProvider],
})
export class PaymentsModule {}
