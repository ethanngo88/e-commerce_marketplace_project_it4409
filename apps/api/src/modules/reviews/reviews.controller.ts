import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Paginated } from '../../common/pagination/paginated';
import {
  CreateReviewDto,
  MyReviewDto,
  QueryMyReviewsDto,
  QueryProductReviewsDto,
  ReviewDto,
  UpdateReviewDto,
} from './dto/review.dto';
import { ReviewsService } from './reviews.service';

const uuidPipe = (label: string) =>
  new ParseUUIDPipe({
    exceptionFactory: () =>
      new AppException(
        ErrorCode.VALIDATION_ERROR,
        `${label} phải là UUID hợp lệ`,
        HttpStatus.BAD_REQUEST,
      ),
  });

const productIdPipe = uuidPipe('ID sản phẩm');
const reviewIdPipe = uuidPipe('ID đánh giá');

@ApiTags('Reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('products/:productId/reviews')
  @Public()
  @ApiOperation({ summary: 'Danh sách đánh giá công khai của một sản phẩm' })
  @ApiResponse({ status: 200, type: [ReviewDto] })
  @ApiResponse({ status: 404, description: 'PRODUCT_NOT_FOUND' })
  listForProduct(
    @Param('productId', productIdPipe) productId: string,
    @Query() query: QueryProductReviewsDto,
  ): Promise<Paginated<ReviewDto>> {
    return this.reviews.listForProduct(productId, query);
  }

  @Post('reviews')
  @ApiBearerAuth()
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Viết đánh giá cho một sản phẩm đã mua' })
  @ApiResponse({ status: 201, type: ReviewDto })
  @ApiResponse({ status: 403, description: 'REVIEW_NOT_ALLOWED' })
  @ApiResponse({ status: 404, description: 'ORDER_ITEM_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'REVIEW_ALREADY_EXISTS' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateReviewDto,
  ): Promise<ReviewDto> {
    return this.reviews.create(userId, dto);
  }

  @Patch('reviews/:id')
  @ApiBearerAuth()
  @Roles(Role.CUSTOMER)
  @ApiOperation({
    summary: 'Chỉnh sửa đánh giá của bản thân trong vòng 7 ngày',
  })
  @ApiResponse({ status: 200, type: ReviewDto })
  @ApiResponse({ status: 403, description: 'REVIEW_EDIT_EXPIRED' })
  @ApiResponse({ status: 404, description: 'REVIEW_NOT_FOUND' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', reviewIdPipe) reviewId: string,
    @Body() dto: UpdateReviewDto,
  ): Promise<ReviewDto> {
    return this.reviews.update(userId, reviewId, dto);
  }

  @Get('reviews/me')
  @ApiBearerAuth()
  @Roles(Role.CUSTOMER)
  @ApiOperation({ summary: 'Danh sách đánh giá tôi đã viết' })
  @ApiResponse({ status: 200, type: [MyReviewDto] })
  listMyReviews(
    @CurrentUser('id') userId: string,
    @Query() query: QueryMyReviewsDto,
  ): Promise<Paginated<MyReviewDto>> {
    return this.reviews.listMyReviews(userId, query);
  }
}
