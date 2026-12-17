import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PaymentsModule } from '../payments/payments.module';
import { UsersModule } from '../users/users.module';
import { VouchersModule } from '../vouchers/vouchers.module';
import { OrdersEventsListener } from './orders-events.listener';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { SellerOrdersController } from './seller-orders.controller';

@Module({
  imports: [
    CartModule,
    InventoryModule,
    PaymentsModule,
    UsersModule,
    VouchersModule,
  ],
  controllers: [OrdersController, SellerOrdersController],
  providers: [OrdersService, OrdersEventsListener],
  exports: [OrdersService],
})
export class OrdersModule {}
