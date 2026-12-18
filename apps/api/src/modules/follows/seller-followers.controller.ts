import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { ApprovedSellerGuard } from '../../common/guards/approved-seller.guard';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { StoreFollowerDto } from './dto/follow.dto';
import { FollowsService } from './follows.service';

@ApiTags('Seller Followers')
@ApiBearerAuth()
@UseGuards(ApprovedSellerGuard)
@Controller('seller/followers')
export class SellerFollowersController {
  constructor(private readonly follows: FollowsService) {}

  @Get()
  @ApiOperation({ summary: 'Người theo dõi cửa hàng, mới nhất trước' })
  @ApiResponse({ status: 200, type: [StoreFollowerDto] })
  list(
    @CurrentStore('storeId') storeId: string,
    @Query() query: PageQueryDto,
  ): Promise<Paginated<StoreFollowerDto>> {
    return this.follows.listFollowers(storeId, query);
  }
}
