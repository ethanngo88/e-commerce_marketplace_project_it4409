import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { CartService } from './cart.service';
import { AddCartItemDto, CartDto, UpdateCartItemDto } from './dto/cart.dto';

const cartItemIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID mục giỏ hàng phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

@ApiTags('Cart')
@ApiBearerAuth()
@Roles(Role.CUSTOMER)
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Xem giỏ hàng hiện tại (nhóm theo cửa hàng)' })
  @ApiResponse({ status: 200, type: CartDto })
  getCart(@CurrentUser('id') userId: string): Promise<CartDto> {
    return this.cart.getCart(userId);
  }

  @Post('items')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Thêm sản phẩm vào giỏ hàng (cộng dồn nếu đã có)' })
  @ApiResponse({ status: 201, type: CartDto })
  @ApiResponse({
    status: 400,
    description:
      'VARIANT_NOT_AVAILABLE, CANNOT_BUY_OWN_PRODUCT, CART_LIMIT_REACHED',
  })
  @ApiResponse({ status: 409, description: 'INSUFFICIENT_STOCK' })
  addItem(
    @CurrentUser('id') userId: string,
    @Body() dto: AddCartItemDto,
  ): Promise<CartDto> {
    return this.cart.addItem(userId, dto);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Cập nhật số lượng mục trong giỏ hàng' })
  @ApiResponse({ status: 200, type: CartDto })
  @ApiResponse({ status: 404, description: 'CART_ITEM_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'INSUFFICIENT_STOCK' })
  updateItem(
    @CurrentUser('id') userId: string,
    @Param('id', cartItemIdPipe) cartItemId: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartDto> {
    return this.cart.updateItem(userId, cartItemId, dto);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Xóa một mục khỏi giỏ hàng' })
  @ApiResponse({ status: 200, type: CartDto })
  @ApiResponse({ status: 404, description: 'CART_ITEM_NOT_FOUND' })
  removeItem(
    @CurrentUser('id') userId: string,
    @Param('id', cartItemIdPipe) cartItemId: string,
  ): Promise<CartDto> {
    return this.cart.removeItem(userId, cartItemId);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa toàn bộ giỏ hàng' })
  @ApiResponse({ status: 204 })
  clearCart(@CurrentUser('id') userId: string): Promise<void> {
    return this.cart.clearCart(userId);
  }
}
