import { Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PageQueryDto } from '../../common/pagination/page-query.dto';
import { Paginated } from '../../common/pagination/paginated';
import { ProductSummaryDto } from '../products/dto/product-response.dto';
import { QueryProductsDto } from '../products/dto/query-products.dto';
import { FollowedStoreDto, FollowStatusDto } from './dto/follow.dto';
import { FollowsService } from './follows.service';

@ApiTags('Follows')
@ApiBearerAuth()
@Roles(Role.CUSTOMER)
@Controller('follows')
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @Get('stores')
  @ApiOperation({ summary: 'Các cửa hàng khách đang theo dõi' })
  @ApiResponse({ status: 200, type: [FollowedStoreDto] })
  listStores(
    @CurrentUser('id') userId: string,
    @Query() query: PageQueryDto,
  ): Promise<Paginated<FollowedStoreDto>> {
    return this.follows.listFollowedStores(userId, query);
  }

  @Get('products')
  @ApiOperation({
    summary:
      'Sản phẩm từ các cửa hàng đang theo dõi (cùng bộ lọc với GET /products)',
  })
  @ApiResponse({ status: 200, type: [ProductSummaryDto] })
  listProducts(
    @CurrentUser('id') userId: string,
    @Query() query: QueryProductsDto,
  ): Promise<Paginated<ProductSummaryDto>> {
    return this.follows.searchFollowedProducts(userId, query);
  }

  @Get('stores/:slug')
  @ApiOperation({ summary: 'Khách có đang theo dõi cửa hàng này không' })
  @ApiResponse({ status: 200, type: FollowStatusDto })
  @ApiResponse({ status: 404, description: 'STORE_NOT_FOUND' })
  getStatus(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
  ): Promise<FollowStatusDto> {
    return this.follows.getStatus(userId, slug);
  }

  @Put('stores/:slug')
  @ApiOperation({ summary: 'Theo dõi cửa hàng (gọi lại không lỗi)' })
  @ApiResponse({ status: 200, type: FollowStatusDto })
  @ApiResponse({ status: 400, description: 'CANNOT_FOLLOW_OWN_STORE' })
  @ApiResponse({ status: 404, description: 'STORE_NOT_FOUND' })
  follow(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
  ): Promise<FollowStatusDto> {
    return this.follows.follow(userId, slug);
  }

  @Delete('stores/:slug')
  @ApiOperation({ summary: 'Bỏ theo dõi cửa hàng (gọi lại không lỗi)' })
  @ApiResponse({ status: 200, type: FollowStatusDto })
  @ApiResponse({ status: 404, description: 'STORE_NOT_FOUND' })
  unfollow(
    @CurrentUser('id') userId: string,
    @Param('slug') slug: string,
  ): Promise<FollowStatusDto> {
    return this.follows.unfollow(userId, slug);
  }
}
