import { HttpStatus } from '@nestjs/common';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import { BannerTheme, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CloudinaryService } from '../../upload/cloudinary.service';
import { BANNER_IMAGE_FOLDER, BannersService } from './banners.service';
import { MAX_BANNERS, MAX_PUBLIC_BANNERS } from './dto/banner.dto';

async function expectAppError(
  promise: Promise<unknown>,
  code: string,
  status: HttpStatus,
): Promise<void> {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
  expect((error as AppException).getStatus()).toBe(status);
}

describe('BannersService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let cloudinary: DeepMockProxy<CloudinaryService>;
  let service: BannersService;

  const file = { buffer: Buffer.from('img') } as Express.Multer.File;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      (fn: (tx: PrismaService) => unknown) => fn(prisma),
    );
    cloudinary = mockDeep<CloudinaryService>();
    cloudinary.deleteImage.mockResolvedValue(undefined);
    service = new BannersService(prisma, cloudinary);
  });

  it('should list only active banners inside their time window', async () => {
    prisma.banner.findMany.mockResolvedValue([]);
    const now = new Date('2026-12-18T10:00:00Z');

    await service.listPublic(now);

    expect(prisma.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        take: MAX_PUBLIC_BANNERS,
      }),
    );
  });

  describe('create', () => {
    const dto = {
      title: 'Sale cuối năm',
      ctaLabel: 'Mua ngay',
      linkUrl: '/products',
    };

    it('should append the banner after the last one', async () => {
      prisma.banner.count.mockResolvedValue(4);
      prisma.banner.findFirst.mockResolvedValue({ sortOrder: 3 } as never);
      prisma.banner.create.mockResolvedValue({ id: 'b5' } as never);

      await service.create({ ...dto, theme: BannerTheme.PROMO });

      expect(prisma.banner.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            sortOrder: 4,
            eyebrow: null,
            description: null,
          }) as unknown,
        }),
      );
    });

    it('should reject a time window that ends before it starts', async () => {
      await expectAppError(
        service.create({
          ...dto,
          startsAt: '2026-12-20T00:00:00Z',
          endsAt: '2026-12-19T00:00:00Z',
        }),
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
      expect(prisma.banner.create).not.toHaveBeenCalled();
    });

    it('should stop at the banner limit', async () => {
      prisma.banner.count.mockResolvedValue(MAX_BANNERS);
      prisma.banner.findFirst.mockResolvedValue(null);

      await expectAppError(
        service.create(dto),
        ErrorCode.BANNER_LIMIT_REACHED,
        HttpStatus.CONFLICT,
      );
    });
  });

  describe('update', () => {
    it('should check the new end time against the stored start time', async () => {
      prisma.banner.findUnique.mockResolvedValue({
        startsAt: new Date('2026-12-20T00:00:00Z'),
        endsAt: null,
      } as never);

      await expectAppError(
        service.update('b1', { endsAt: '2026-12-10T00:00:00Z' }),
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    });

    it('should clear the window when null is sent', async () => {
      prisma.banner.findUnique.mockResolvedValue({
        startsAt: new Date('2026-12-20T00:00:00Z'),
        endsAt: new Date('2026-12-25T00:00:00Z'),
      } as never);
      prisma.banner.update.mockResolvedValue({ id: 'b1' } as never);

      await service.update('b1', { startsAt: null, endsAt: null });

      expect(prisma.banner.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            startsAt: null,
            endsAt: null,
          }) as unknown,
        }),
      );
    });

    it('should return 404 for an unknown banner', async () => {
      prisma.banner.findUnique.mockResolvedValue(null);
      await expectAppError(
        service.update('missing', { title: 'x' }),
        ErrorCode.BANNER_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    });
  });

  it('should delete the image of a removed banner', async () => {
    prisma.banner.delete.mockResolvedValue({ imagePublicId: 'pid-1' } as never);
    await service.remove('b1');
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('pid-1');
  });

  it('should map a missing banner on delete to 404', async () => {
    prisma.banner.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );
    await expectAppError(
      service.remove('missing'),
      ErrorCode.BANNER_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  });

  describe('reorder', () => {
    beforeEach(() => {
      (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
        { id: 'a' },
        { id: 'b' },
      ]);
      prisma.banner.findMany.mockResolvedValue([]);
    });

    it('should write the new positions', async () => {
      await service.reorder(['b', 'a']);
      expect(prisma.banner.update).toHaveBeenNthCalledWith(1, {
        where: { id: 'b' },
        data: { sortOrder: 0 },
      });
      expect(prisma.banner.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'a' },
        data: { sortOrder: 1 },
      });
    });

    it('should reject a list that does not match the stored banners', async () => {
      await expectAppError(
        service.reorder(['a', 'c']),
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
      expect(prisma.banner.update).not.toHaveBeenCalled();
    });
  });

  describe('images', () => {
    beforeEach(() => {
      prisma.banner.findUnique.mockResolvedValue({ id: 'b1' } as never);
      cloudinary.uploadImage.mockResolvedValue({
        url: 'https://res.cloudinary.com/x/new.png',
        publicId: 'new-pid',
      });
    });

    it('should replace the image and delete the previous one', async () => {
      (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
        { image_public_id: 'old-pid' },
      ]);
      prisma.banner.update.mockResolvedValue({ id: 'b1' } as never);

      await service.uploadImage('b1', file);

      expect(cloudinary.uploadImage).toHaveBeenCalledWith(
        file,
        BANNER_IMAGE_FOLDER,
      );
      expect(prisma.banner.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            imageUrl: 'https://res.cloudinary.com/x/new.png',
            imagePublicId: 'new-pid',
          },
        }),
      );
      expect(cloudinary.deleteImage).toHaveBeenCalledWith('old-pid');
      expect(cloudinary.deleteImage).not.toHaveBeenCalledWith('new-pid');
    });

    it('should delete the new upload if saving it fails', async () => {
      (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([]);

      await expectAppError(
        service.uploadImage('b1', file),
        ErrorCode.BANNER_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
      expect(cloudinary.deleteImage).toHaveBeenCalledWith('new-pid');
    });

    it('should not upload anything for an unknown banner', async () => {
      prisma.banner.findUnique.mockResolvedValue(null);
      await expectAppError(
        service.uploadImage('missing', file),
        ErrorCode.BANNER_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
      expect(cloudinary.uploadImage).not.toHaveBeenCalled();
    });

    it('should remove the image and delete it from Cloudinary', async () => {
      (prisma.$queryRaw as unknown as jest.Mock).mockResolvedValue([
        { image_public_id: 'old-pid' },
      ]);
      prisma.banner.update.mockResolvedValue({ id: 'b1' } as never);

      await service.removeImage('b1');

      expect(prisma.banner.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { imageUrl: null, imagePublicId: null },
        }),
      );
      expect(cloudinary.deleteImage).toHaveBeenCalledWith('old-pid');
    });
  });
});
