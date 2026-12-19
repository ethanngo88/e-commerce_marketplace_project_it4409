import { JwtService } from '@nestjs/jwt';
import { Role } from '../../src/common/auth/auth-user';
import { ProductStatus, SellerStatus } from '../../src/generated/prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';

export async function cleanCommerceDatabase(
  prisma: PrismaService,
): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      admin_audit_logs,
      announcements,
      messages,
      conversations,
      store_follows,
      voucher_redemptions,
      vouchers,
      notifications,
      reviews,
      order_items,
      refunds,
      payments,
      seller_orders,
      orders,
      cart_items,
      carts,
      inventory,
      product_variants,
      product_images,
      products,
      categories,
      stores,
      sellers,
      addresses,
      refresh_tokens,
      user_roles,
      users
    RESTART IDENTITY CASCADE
  `);
}

export async function ensureRoles(prisma: PrismaService): Promise<void> {
  for (const name of [Role.CUSTOMER, Role.SELLER, Role.ADMIN]) {
    await prisma.role.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }
}

export async function createTestUser(
  prisma: PrismaService,
  input: {
    email: string;
    fullName?: string;
    roles?: Role[];
    phone?: string;
  },
) {
  const roles = input.roles ?? [Role.CUSTOMER];
  const roleRows = await prisma.role.findMany({
    where: { name: { in: roles } },
  });

  return prisma.user.create({
    data: {
      email: input.email.toLowerCase(),
      passwordHash: '$2b$04$testonlyhashvaluenotusedforlogin0000000000000000',
      fullName: input.fullName ?? 'Nguyễn Văn Test',
      phone: input.phone ?? '0901234567',
      userRoles: {
        create: roleRows.map((r) => ({ roleId: r.id })),
      },
    },
    select: {
      id: true,
      email: true,
      fullName: true,
    },
  });
}

export async function createTestAddress(
  prisma: PrismaService,
  userId: string,
  overrides: Partial<{
    recipientName: string;
    phone: string;
    province: string;
    district: string;
    ward: string;
    street: string;
    isDefault: boolean;
  }> = {},
) {
  return prisma.address.create({
    data: {
      userId,
      recipientName: overrides.recipientName ?? 'Nguyễn Văn Khách',
      phone: overrides.phone ?? '0901234567',
      province: overrides.province ?? 'Hà Nội',
      district: overrides.district ?? 'Hai Bà Trưng',
      ward: overrides.ward ?? 'Bách Khoa',
      street: overrides.street ?? '12 Tạ Quang Bửu',
      isDefault: overrides.isDefault ?? true,
    },
  });
}

export async function createTestSellerWithStore(
  prisma: PrismaService,
  input: {
    email: string;
    storeName: string;
    storeSlug: string;
    status?: SellerStatus;
    fullName?: string;
  },
) {
  const user = await createTestUser(prisma, {
    email: input.email,
    fullName: input.fullName ?? input.storeName,
    roles: [Role.CUSTOMER, Role.SELLER],
  });

  const seller = await prisma.seller.create({
    data: {
      userId: user.id,
      businessName: input.storeName,
      phone: '0909876543',
      status: input.status ?? SellerStatus.APPROVED,
      approvedAt:
        (input.status ?? SellerStatus.APPROVED) === SellerStatus.APPROVED
          ? new Date()
          : null,
      store: {
        create: {
          name: input.storeName,
          slug: input.storeSlug,
          description: `Mô tả ${input.storeName}`,
        },
      },
    },
    include: { store: true },
  });

  return {
    user,
    seller,
    store: seller.store!,
  };
}

export async function createTestCategory(
  prisma: PrismaService,
  input: { name?: string; slug?: string } = {},
) {
  return prisma.category.create({
    data: {
      name: input.name ?? 'Thời trang',
      slug:
        input.slug ??
        `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      isActive: true,
    },
  });
}

export async function createTestProduct(
  prisma: PrismaService,
  input: {
    storeId: string;
    categoryId: string;
    name: string;
    slug: string;
    price: number;
    stock: number;
    sku?: string;
    variantName?: string;
    status?: ProductStatus;
    variantActive?: boolean;
    lowStockThreshold?: number;
  },
) {
  return prisma.product.create({
    data: {
      storeId: input.storeId,
      categoryId: input.categoryId,
      name: input.name,
      slug: input.slug,
      description: `Mô tả ${input.name}`,
      status: input.status ?? ProductStatus.ACTIVE,
      minPrice: input.price,
      images: {
        create: [
          {
            url: `https://placehold.co/400x400?text=${encodeURIComponent(input.slug)}`,
            publicId: `test/${input.slug}`,
            sortOrder: 0,
          },
        ],
      },
      variants: {
        create: [
          {
            sku: input.sku ?? `SKU-${input.slug.toUpperCase()}`,
            name: input.variantName ?? 'Mặc định',
            attributes: {},
            price: input.price,
            isActive: input.variantActive ?? true,
            inventory: {
              create: {
                quantity: input.stock,
                lowStockThreshold: input.lowStockThreshold ?? 5,
              },
            },
          },
        ],
      },
    },
    include: {
      variants: {
        include: { inventory: true },
      },
      images: true,
    },
  });
}

export function signAccessToken(
  jwt: JwtService,
  user: { id: string; email: string },
  roles: Role[],
): Promise<string> {
  return jwt.signAsync({
    sub: user.id,
    email: user.email,
    roles,
  });
}
