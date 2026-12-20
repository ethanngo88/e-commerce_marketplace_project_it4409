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
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import {
  AuditAction,
  AuditLog,
  AuditTarget,
} from '../../common/audit/audit-log.decorator';
import { Role } from '../../common/auth/auth-user';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { BannersService } from './banners.service';
import {
  BannerDto,
  CreateBannerDto,
  ReorderBannersDto,
  UpdateBannerDto,
} from './dto/banner.dto';

/** Multer giữ file trong RAM; giới hạn hơi lớn hơn 5MB để trả lỗi tiếng Việt từ validateImageFile. */
const MULTER_MEMORY_LIMIT_BYTES = 6 * 1024 * 1024;

const bannerIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new AppException(
      ErrorCode.VALIDATION_ERROR,
      'ID banner phải là UUID hợp lệ',
      HttpStatus.BAD_REQUEST,
    ),
});

@ApiTags('Admin Banners')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/banners')
export class AdminBannersController {
  constructor(private readonly banners: BannersService) {}

  @Get()
  @ApiOperation({ summary: 'Mọi banner (kể cả đang tắt), theo thứ tự' })
  @ApiResponse({ status: 200, type: [BannerDto] })
  list(): Promise<BannerDto[]> {
    return this.banners.listAdmin();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @AuditLog({
    action: AuditAction.BANNER_CREATED,
    targetType: AuditTarget.BANNER,
  })
  @ApiOperation({ summary: 'Tạo banner, xếp cuối danh sách' })
  @ApiResponse({ status: 201, type: BannerDto })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  @ApiResponse({ status: 409, description: 'BANNER_LIMIT_REACHED' })
  create(@Body() dto: CreateBannerDto): Promise<BannerDto> {
    return this.banners.create(dto);
  }

  // Khai báo trước ':id' để "order" không bị hiểu là ID.
  @Put('order')
  @AuditLog({
    action: AuditAction.BANNER_REORDERED,
    targetType: AuditTarget.BANNER,
  })
  @ApiOperation({ summary: 'Xếp lại thứ tự hiển thị của mọi banner' })
  @ApiResponse({ status: 200, type: [BannerDto] })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR' })
  reorder(@Body() dto: ReorderBannersDto): Promise<BannerDto[]> {
    return this.banners.reorder(dto.ids);
  }

  @Patch(':id')
  @AuditLog({
    action: AuditAction.BANNER_UPDATED,
    targetType: AuditTarget.BANNER,
  })
  @ApiOperation({ summary: 'Sửa nội dung, bật/tắt hoặc đổi khung thời gian' })
  @ApiResponse({ status: 200, type: BannerDto })
  @ApiResponse({ status: 404, description: 'BANNER_NOT_FOUND' })
  update(
    @Param('id', bannerIdPipe) id: string,
    @Body() dto: UpdateBannerDto,
  ): Promise<BannerDto> {
    return this.banners.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuditLog({
    action: AuditAction.BANNER_DELETED,
    targetType: AuditTarget.BANNER,
  })
  @ApiOperation({ summary: 'Xóa banner (và ảnh của nó trên Cloudinary)' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'BANNER_NOT_FOUND' })
  remove(@Param('id', bannerIdPipe) id: string): Promise<void> {
    return this.banners.remove(id);
  }

  @Post(':id/image')
  @HttpCode(HttpStatus.OK)
  @AuditLog({
    action: AuditAction.BANNER_IMAGE_UPDATED,
    targetType: AuditTarget.BANNER,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({
    summary: 'Tải ảnh nền banner (JPEG/PNG/WebP, ≤ 5MB), thay ảnh cũ',
  })
  @ApiResponse({ status: 200, type: BannerDto })
  @ApiResponse({ status: 400, description: 'INVALID_FILE' })
  @ApiResponse({ status: 404, description: 'BANNER_NOT_FOUND' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MULTER_MEMORY_LIMIT_BYTES },
    }),
  )
  uploadImage(
    @Param('id', bannerIdPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<BannerDto> {
    return this.banners.uploadImage(id, file);
  }

  @Delete(':id/image')
  @AuditLog({
    action: AuditAction.BANNER_IMAGE_REMOVED,
    targetType: AuditTarget.BANNER,
  })
  @ApiOperation({ summary: 'Gỡ ảnh nền, banner quay về nền màu theo kiểu' })
  @ApiResponse({ status: 200, type: BannerDto })
  @ApiResponse({ status: 404, description: 'BANNER_NOT_FOUND' })
  removeImage(@Param('id', bannerIdPipe) id: string): Promise<BannerDto> {
    return this.banners.removeImage(id);
  }
}
