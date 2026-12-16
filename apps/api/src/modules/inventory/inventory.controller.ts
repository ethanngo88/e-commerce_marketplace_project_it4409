import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { ApprovedSellerGuard } from '../../common/guards/approved-seller.guard';
import { Paginated } from '../../common/pagination/paginated';
import {
  InventoryItemDto,
  InventoryUpdateResponseDto,
  QueryInventoryDto,
  UpdateInventoryDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

const variantIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID biến thể phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

@ApiTags('Seller Inventory')
@ApiBearerAuth()
@UseGuards(ApprovedSellerGuard)
@Controller('seller/inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách tồn kho các biến thể của cửa hàng' })
  @ApiResponse({ status: 200, type: [InventoryItemDto] })
  list(
    @CurrentStore('storeId') storeId: string,
    @Query() query: QueryInventoryDto,
  ): Promise<Paginated<InventoryItemDto>> {
    return this.inventory.list(storeId, query);
  }

  @Patch(':variantId')
  @ApiOperation({
    summary: 'Cập nhật số lượng tồn kho và ngưỡng cảnh báo cho biến thể',
  })
  @ApiResponse({ status: 200, type: InventoryUpdateResponseDto })
  @ApiResponse({ status: 404, description: 'VARIANT_NOT_FOUND' })
  update(
    @CurrentStore('storeId') storeId: string,
    @Param('variantId', variantIdPipe) variantId: string,
    @Body() dto: UpdateInventoryDto,
  ): Promise<InventoryUpdateResponseDto> {
    return this.inventory.update(storeId, variantId, dto);
  }
}
