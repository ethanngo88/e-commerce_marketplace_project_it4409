import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PaymentsModule } from '../payments/payments.module';
import { UsersModule } from '../users/users.module';
import { VouchersModule } from '../vouchers/vouchers.module';
import { CheckoutService } from './checkout.service';
import { OrdersEventsListener } from './orders-events.listener';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { SellerOrderTransitionsService } from './seller-order-transitions.service';
import { SellerOrdersController } from './seller-orders.controller';
import { SellerOrdersService } from './seller-orders.service';

@Module({
  imports: [
    CartModule,
    InventoryModule,
    PaymentsModule,
    UsersModule,
    VouchersModule,
  ],
  controllers: [OrdersController, SellerOrdersController],
  providers: [
    CheckoutService,
    OrdersService,
    SellerOrdersService,
    SellerOrderTransitionsService,
    OrdersEventsListener,
  ],
  exports: [SellerOrderTransitionsService],
})
export class OrdersModule {}
