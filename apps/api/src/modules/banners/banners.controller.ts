import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { BannersService } from './banners.service';
import { PublicBannerDto } from './dto/banner.dto';

@ApiTags('Banners')
@Controller('banners')
export class BannersController {
  constructor(private readonly banners: BannersService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Banner trang chủ đang hiển thị (tối đa 10, theo thứ tự)',
  })
  @ApiResponse({ status: 200, type: [PublicBannerDto] })
  list(): Promise<PublicBannerDto[]> {
    return this.banners.listPublic();
  }
}
