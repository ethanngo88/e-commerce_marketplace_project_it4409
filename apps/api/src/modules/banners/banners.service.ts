import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CloudinaryService } from '../../upload/cloudinary.service';
import {
  BannerDto,
  CreateBannerDto,
  MAX_BANNERS,
  MAX_PUBLIC_BANNERS,
  PublicBannerDto,
  UpdateBannerDto,
} from './dto/banner.dto';

export const BANNER_IMAGE_FOLDER = 'marketplace/banners';

const PUBLIC_BANNER_SELECT = {
  id: true,
  eyebrow: true,
  title: true,
  description: true,
  ctaLabel: true,
  linkUrl: true,
  theme: true,
  imageUrl: true,
} satisfies Prisma.BannerSelect;

const BANNER_SELECT = {
  ...PUBLIC_BANNER_SELECT,
  sortOrder: true,
  isActive: true,
  startsAt: true,
  endsAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BannerSelect;

const BANNER_ORDER: Prisma.BannerOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
];

function toDateOrNull(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  return value === null ? null : new Date(value);
}

function assertTimeWindow(startsAt: Date | null, endsAt: Date | null): void {
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new AppException(
      ErrorCode.VALIDATION_ERROR,
      'Thời điểm kết thúc phải sau thời điểm bắt đầu',
      HttpStatus.BAD_REQUEST,
      [{ field: 'endsAt', message: 'endsAt phải sau startsAt' }],
    );
  }
}

function bannerNotFound(): AppException {
  return new AppException(
    ErrorCode.BANNER_NOT_FOUND,
    'Không tìm thấy banner',
    HttpStatus.NOT_FOUND,
  );
}

@Injectable()
export class BannersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  /** Banner đang bật và đang trong khung thời gian hiển thị, theo thứ tự Admin xếp. */
  listPublic(now = new Date()): Promise<PublicBannerDto[]> {
    return this.prisma.banner.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: BANNER_ORDER,
      take: MAX_PUBLIC_BANNERS,
      select: PUBLIC_BANNER_SELECT,
    });
  }

  listAdmin(): Promise<BannerDto[]> {
    return this.prisma.banner.findMany({
      orderBy: BANNER_ORDER,
      select: BANNER_SELECT,
    });
  }

  async create(dto: CreateBannerDto): Promise<BannerDto> {
    const startsAt = toDateOrNull(dto.startsAt) ?? null;
    const endsAt = toDateOrNull(dto.endsAt) ?? null;
    assertTimeWindow(startsAt, endsAt);

    const [count, last] = await Promise.all([
      this.prisma.banner.count(),
      this.prisma.banner.findFirst({
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true },
      }),
    ]);
    if (count >= MAX_BANNERS) {
      throw new AppException(
        ErrorCode.BANNER_LIMIT_REACHED,
        `Chỉ được có tối đa ${MAX_BANNERS} banner, hãy xóa bớt banner cũ`,
        HttpStatus.CONFLICT,
      );
    }

    return this.prisma.banner.create({
      data: {
        eyebrow: dto.eyebrow ?? null,
        title: dto.title,
        description: dto.description ?? null,
        ctaLabel: dto.ctaLabel,
        linkUrl: dto.linkUrl,
        theme: dto.theme,
        isActive: dto.isActive,
        startsAt,
        endsAt,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
      select: BANNER_SELECT,
    });
  }

  async update(id: string, dto: UpdateBannerDto): Promise<BannerDto> {
    const existing = await this.prisma.banner.findUnique({
      where: { id },
      select: { startsAt: true, endsAt: true },
    });
    if (!existing) {
      throw bannerNotFound();
    }

    const startsAt = toDateOrNull(dto.startsAt);
    const endsAt = toDateOrNull(dto.endsAt);
    assertTimeWindow(
      startsAt === undefined ? existing.startsAt : startsAt,
      endsAt === undefined ? existing.endsAt : endsAt,
    );

    return this.prisma.banner.update({
      where: { id },
      data: {
        eyebrow: dto.eyebrow,
        title: dto.title,
        description: dto.description,
        ctaLabel: dto.ctaLabel,
        linkUrl: dto.linkUrl,
        theme: dto.theme,
        isActive: dto.isActive,
        startsAt,
        endsAt,
      },
      select: BANNER_SELECT,
    });
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.prisma.banner
      .delete({ where: { id }, select: { imagePublicId: true } })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2025'
        ) {
          throw bannerNotFound();
        }
        throw error;
      });
    await this.deleteImageQuietly(deleted.imagePublicId);
  }

  /** Xếp lại thứ tự: `ids` phải gồm đúng mọi banner hiện có. */
  async reorder(ids: string[]): Promise<BannerDto[]> {
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM banners FOR UPDATE
      `;
      const existing = new Set(rows.map((row) => row.id));
      const sameSet =
        existing.size === ids.length && ids.every((id) => existing.has(id));
      if (!sameSet) {
        throw new AppException(
          ErrorCode.VALIDATION_ERROR,
          'Danh sách banner đã thay đổi, hãy tải lại trang rồi xếp lại',
          HttpStatus.BAD_REQUEST,
          [{ field: 'ids', message: 'ids phải gồm đúng mọi banner hiện có' }],
        );
      }
      for (const [index, id] of ids.entries()) {
        await tx.banner.update({ where: { id }, data: { sortOrder: index } });
      }
    });
    return this.listAdmin();
  }

  async uploadImage(
    id: string,
    file: Express.Multer.File | undefined,
  ): Promise<BannerDto> {
    const exists = await this.prisma.banner.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) {
      throw bannerNotFound();
    }

    const uploaded = await this.cloudinary.uploadImage(
      file as Express.Multer.File,
      BANNER_IMAGE_FOLDER,
    );

    let previousPublicId: string | null;
    let banner: BannerDto;
    try {
      ({ previousPublicId, banner } = await this.replaceImage(id, {
        url: uploaded.url,
        publicId: uploaded.publicId,
      }));
    } catch (error) {
      await this.deleteImageQuietly(uploaded.publicId);
      throw error;
    }
    await this.deleteImageQuietly(previousPublicId);
    return banner;
  }

  async removeImage(id: string): Promise<BannerDto> {
    const { previousPublicId, banner } = await this.replaceImage(id, null);
    await this.deleteImageQuietly(previousPublicId);
    return banner;
  }

  /** Đổi ảnh trong transaction có khóa dòng để hai lần tải lên cùng lúc không làm mất dấu ảnh cũ. */
  private replaceImage(
    id: string,
    image: { url: string; publicId: string } | null,
  ): Promise<{ previousPublicId: string | null; banner: BannerDto }> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ image_public_id: string | null }>
      >`
        SELECT image_public_id FROM banners WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (rows.length === 0) {
        throw bannerNotFound();
      }
      const banner = await tx.banner.update({
        where: { id },
        data: {
          imageUrl: image?.url ?? null,
          imagePublicId: image?.publicId ?? null,
        },
        select: BANNER_SELECT,
      });
      return { previousPublicId: rows[0].image_public_id, banner };
    });
  }

  /** CloudinaryService.deleteImage tự bỏ qua lỗi: ảnh mồ côi không làm hỏng thao tác chính. */
  private async deleteImageQuietly(publicId: string | null): Promise<void> {
    if (publicId) {
      await this.cloudinary.deleteImage(publicId);
    }
  }
}
