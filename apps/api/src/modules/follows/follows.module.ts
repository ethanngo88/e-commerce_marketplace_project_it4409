import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { SellersModule } from '../sellers/sellers.module';
import { FollowsController } from './follows.controller';
import { FollowsService } from './follows.service';
import { SellerFollowersController } from './seller-followers.controller';

@Module({
  imports: [ProductsModule, SellersModule],
  controllers: [FollowsController, SellerFollowersController],
  providers: [FollowsService],
  exports: [FollowsService],
})
export class FollowsModule {}
