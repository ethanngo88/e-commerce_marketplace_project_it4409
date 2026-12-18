import { Module } from '@nestjs/common';
import { SellersModule } from '../sellers/sellers.module';
import { AdminVouchersController } from './admin-vouchers.controller';
import { SellerVouchersController } from './seller-vouchers.controller';
import { VouchersController } from './vouchers.controller';
import { VouchersService } from './vouchers.service';

@Module({
  imports: [SellersModule],
  controllers: [
    VouchersController,
    SellerVouchersController,
    AdminVouchersController,
  ],
  providers: [VouchersService],
  exports: [VouchersService],
})
export class VouchersModule {}
