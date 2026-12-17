import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AvailableVoucherDto,
  AvailableVouchersQueryDto,
} from './dto/voucher.dto';
import { VouchersService } from './vouchers.service';

@ApiTags('Vouchers')
@ApiBearerAuth()
@Roles(Role.CUSTOMER)
@Controller('vouchers')
export class VouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Get('available')
  @ApiOperation({
    summary:
      'Mã của sàn và mã của các cửa hàng trong đơn mà khách còn dùng được (cho trang thanh toán)',
  })
  @ApiResponse({ status: 200, type: [AvailableVoucherDto] })
  listAvailable(
    @CurrentUser('id') userId: string,
    @Query() query: AvailableVouchersQueryDto,
  ): Promise<AvailableVoucherDto[]> {
    return this.vouchers.listAvailable(userId, query.storeIds);
  }
}
