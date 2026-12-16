import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException, ErrorCode } from '../../common/errors/error-codes';
import {
  Prisma,
  ProductStatus,
  SellerStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AddCartItemDto,
  CartDto,
  CartGroupDto,
  CartItemDto,
  UpdateCartItemDto,
} from './dto/cart.dto';

export const MAX_CART_ITEMS = 50;

const CART_ITEMS_SELECT = {
  id: true,
  quantity: true,
  createdAt: true,
  variant: {
    select: {
      id: true,
      name: true,
      price: true,
      isActive: true,
      inventory: { select: { quantity: true } },
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          deletedAt: true,
          images: {
            orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
            take: 1,
            select: { url: true },
          },
          store: {
            select: {
              id: true,
              name: true,
              slug: true,
              seller: { select: { status: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartItemSelect;

type CartItemRecord = Prisma.CartItemGetPayload<{
  select: typeof CART_ITEMS_SELECT;
}>;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async getCart(userId: string): Promise<CartDto> {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: {
        id: true,
        items: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: CART_ITEMS_SELECT,
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      return { itemCount: 0, subtotal: 0, groups: [] };
    }

    return buildCartDto(cart.items);
  }

  async addItem(userId: string, dto: AddCartItemDto): Promise<CartDto> {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: dto.variantId },
      select: {
        id: true,
        isActive: true,
        inventory: { select: { quantity: true } },
        product: {
          select: {
            status: true,
            deletedAt: true,
            store: {
              select: {
                seller: {
                  select: { userId: true, status: true },
                },
              },
            },
          },
        },
      },
    });

    if (!variant) {
      throw variantNotAvailable();
    }

    if (variant.product.store.seller.userId === userId) {
      throw new AppException(
        ErrorCode.CANNOT_BUY_OWN_PRODUCT,
        'Không thể thêm sản phẩm của chính cửa hàng bạn vào giỏ hàng',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (
      !isVariantSellable({
        productStatus: variant.product.status,
        productDeletedAt: variant.product.deletedAt,
        variantIsActive: variant.isActive,
        sellerStatus: variant.product.store.seller.status,
      })
    ) {
      throw variantNotAvailable();
    }

    const availableStock = variant.inventory?.quantity ?? 0;

    await this.prisma.$transaction(async (tx) => {
      const cart = await tx.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
        select: { id: true },
      });

      const existing = await tx.cartItem.findUnique({
        where: {
          cartId_variantId: {
            cartId: cart.id,
            variantId: dto.variantId,
          },
        },
        select: { id: true, quantity: true },
      });

      if (!existing) {
        const count = await tx.cartItem.count({ where: { cartId: cart.id } });
        if (count >= MAX_CART_ITEMS) {
          throw new AppException(
            ErrorCode.CART_LIMIT_REACHED,
            `Giỏ hàng chỉ có thể chứa tối đa ${MAX_CART_ITEMS} sản phẩm khác nhau`,
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const targetQty = (existing?.quantity ?? 0) + dto.quantity;
      if (targetQty > availableStock) {
        throw insufficientStock(dto.variantId, targetQty, availableStock);
      }

      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: targetQty },
        });
      } else {
        await tx.cartItem.create({
          data: {
            cartId: cart.id,
            variantId: dto.variantId,
            quantity: targetQty,
          },
        });
      }
    });

    return this.getCart(userId);
  }

  async updateItem(
    userId: string,
    cartItemId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartDto> {
    const item = await this.prisma.cartItem.findFirst({
      where: {
        id: cartItemId,
        cart: { userId },
      },
      select: {
        id: true,
        variantId: true,
        variant: {
          select: {
            isActive: true,
            inventory: { select: { quantity: true } },
            product: {
              select: {
                status: true,
                deletedAt: true,
                store: {
                  select: {
                    seller: { select: { status: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!item) {
      throw cartItemNotFound();
    }

    if (
      !isVariantSellable({
        productStatus: item.variant.product.status,
        productDeletedAt: item.variant.product.deletedAt,
        variantIsActive: item.variant.isActive,
        sellerStatus: item.variant.product.store.seller.status,
      })
    ) {
      throw variantNotAvailable();
    }

    const availableStock = item.variant.inventory?.quantity ?? 0;
    if (dto.quantity > availableStock) {
      throw insufficientStock(item.variantId, dto.quantity, availableStock);
    }

    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: dto.quantity },
    });

    return this.getCart(userId);
  }

  async removeItem(userId: string, cartItemId: string): Promise<CartDto> {
    const item = await this.prisma.cartItem.findFirst({
      where: {
        id: cartItemId,
        cart: { userId },
      },
      select: { id: true },
    });

    if (!item) {
      throw cartItemNotFound();
    }

    await this.prisma.cartItem.delete({
      where: { id: item.id },
    });

    return this.getCart(userId);
  }

  async clearCart(userId: string): Promise<void> {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!cart) {
      return;
    }

    await this.prisma.cartItem.deleteMany({
      where: { cartId: cart.id },
    });
  }
}

function isVariantSellable(params: {
  productStatus: ProductStatus;
  productDeletedAt: Date | null;
  variantIsActive: boolean;
  sellerStatus: SellerStatus;
}): boolean {
  return (
    params.productStatus === ProductStatus.ACTIVE &&
    params.productDeletedAt === null &&
    params.variantIsActive &&
    params.sellerStatus === SellerStatus.APPROVED
  );
}

function buildCartDto(items: CartItemRecord[]): CartDto {
  const groupMap = new Map<string, CartGroupDto>();
  let itemCount = 0;
  let subtotal = 0;

  for (const record of items) {
    const { variant } = record;
    const { product } = variant;
    const { store } = product;
    const stock = variant.inventory?.quantity ?? 0;
    const available =
      isVariantSellable({
        productStatus: product.status,
        productDeletedAt: product.deletedAt,
        variantIsActive: variant.isActive,
        sellerStatus: store.seller.status,
      }) && stock > 0;
    const lineTotal = variant.price * record.quantity;

    itemCount += record.quantity;
    if (available) {
      subtotal += lineTotal;
    }

    const dtoItem: CartItemDto = {
      id: record.id,
      variantId: variant.id,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      variantName: variant.name,
      imageUrl: product.images[0]?.url ?? null,
      unitPrice: variant.price,
      quantity: record.quantity,
      lineTotal,
      stock,
      available,
    };

    const existingGroup = groupMap.get(store.id);
    if (existingGroup) {
      existingGroup.items.push(dtoItem);
    } else {
      groupMap.set(store.id, {
        store: {
          id: store.id,
          name: store.name,
          slug: store.slug,
        },
        items: [dtoItem],
      });
    }
  }

  return {
    itemCount,
    subtotal,
    groups: [...groupMap.values()],
  };
}

function cartItemNotFound(): AppException {
  return new AppException(
    ErrorCode.CART_ITEM_NOT_FOUND,
    'Không tìm thấy sản phẩm trong giỏ hàng',
    HttpStatus.NOT_FOUND,
  );
}

function variantNotAvailable(): AppException {
  return new AppException(
    ErrorCode.VARIANT_NOT_AVAILABLE,
    'Sản phẩm hoặc phiên bản này hiện không khả dụng',
    HttpStatus.BAD_REQUEST,
  );
}

function insufficientStock(
  variantId: string,
  requested: number,
  available: number,
): AppException {
  return new AppException(
    ErrorCode.INSUFFICIENT_STOCK,
    `Chỉ còn ${available} sản phẩm trong kho`,
    HttpStatus.CONFLICT,
    [{ variantId, requested, available }],
  );
}
