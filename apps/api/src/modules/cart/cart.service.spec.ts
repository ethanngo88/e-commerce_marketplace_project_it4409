import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { ErrorCode } from '../../common/errors/error-codes';
import { ProductStatus, SellerStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CartService, MAX_CART_ITEMS } from './cart.service';

describe('CartService', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: CartService;

  const makeVariant = (overrides: Record<string, unknown> = {}) => ({
    id: 'var-1',
    isActive: true,
    inventory: { quantity: 10 },
    product: {
      status: ProductStatus.ACTIVE,
      deletedAt: null,
      store: {
        seller: {
          userId: 'seller-user-1',
          status: SellerStatus.APPROVED,
        },
      },
    },
    ...overrides,
  });

  const makeCartItemRecord = (overrides: Record<string, unknown> = {}) => ({
    id: 'ci-1',
    quantity: 2,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    variant: {
      id: 'var-1',
      name: 'Đỏ / L',
      price: 150000,
      isActive: true,
      inventory: { quantity: 10 },
      product: {
        id: 'prod-1',
        name: 'Áo thun cotton',
        slug: 'ao-thun-cotton',
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        images: [{ url: 'https://cdn.example.com/1.jpg' }],
        store: {
          id: 'store-1',
          name: 'Shop An',
          slug: 'shop-an',
          seller: { status: SellerStatus.APPROVED },
        },
      },
    },
    ...overrides,
  });

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(
      (fn: (tx: typeof prisma) => unknown) => fn(prisma) as never,
    );
    service = new CartService(prisma);
  });

  describe('getCart', () => {
    it('should return empty cart without creating record when user has no cart', async () => {
      prisma.cart.findUnique.mockResolvedValue(null);

      const result = await service.getCart('user-1');

      expect(result).toEqual({ itemCount: 0, subtotal: 0, groups: [] });
      expect(prisma.cart.upsert).not.toHaveBeenCalled();
    });

    it('should group items by store and exclude unavailable items from subtotal', async () => {
      const availableItem = makeCartItemRecord();
      const unavailableItem = makeCartItemRecord({
        id: 'ci-2',
        quantity: 3,
        variant: {
          id: 'var-2',
          name: 'Xanh / M',
          price: 200000,
          isActive: false,
          inventory: { quantity: 5 },
          product: {
            id: 'prod-2',
            name: 'Quần jean',
            slug: 'quan-jean',
            status: ProductStatus.ACTIVE,
            deletedAt: null,
            images: [],
            store: {
              id: 'store-2',
              name: 'Shop Bình',
              slug: 'shop-binh',
              seller: { status: SellerStatus.APPROVED },
            },
          },
        },
      });

      prisma.cart.findUnique.mockResolvedValue({
        id: 'cart-1',
        items: [availableItem, unavailableItem],
      } as never);

      const result = await service.getCart('user-1');

      expect(result.itemCount).toBe(5);
      expect(result.subtotal).toBe(300000);
      expect(result.groups).toHaveLength(2);
      expect(result.groups[0].items[0].available).toBe(true);
      expect(result.groups[1].items[0].available).toBe(false);
    });
  });

  describe('addItem', () => {
    it('should accumulate quantity when variant already exists in cart', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant() as never,
      );
      prisma.cart.upsert.mockResolvedValue({ id: 'cart-1' } as never);
      prisma.cartItem.findUnique.mockResolvedValue({
        id: 'ci-1',
        quantity: 2,
      } as never);
      prisma.cartItem.update.mockResolvedValue({ id: 'ci-1' } as never);
      prisma.cart.findUnique.mockResolvedValue({
        id: 'cart-1',
        items: [makeCartItemRecord({ quantity: 5 })],
      } as never);

      const result = await service.addItem('user-1', {
        variantId: 'var-1',
        quantity: 3,
      });

      expect(prisma.cartItem.update).toHaveBeenCalledWith({
        where: { id: 'ci-1' },
        data: { quantity: 5 },
      });
      expect(result.itemCount).toBe(5);
    });

    it('should create new cart item when variant is not in cart yet', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant() as never,
      );
      prisma.cart.upsert.mockResolvedValue({ id: 'cart-1' } as never);
      prisma.cartItem.findUnique.mockResolvedValue(null);
      prisma.cartItem.count.mockResolvedValue(0);
      prisma.cartItem.create.mockResolvedValue({ id: 'ci-1' } as never);
      prisma.cart.findUnique.mockResolvedValue({
        id: 'cart-1',
        items: [makeCartItemRecord({ quantity: 2 })],
      } as never);

      const result = await service.addItem('user-1', {
        variantId: 'var-1',
        quantity: 2,
      });

      expect(prisma.cartItem.create).toHaveBeenCalledWith({
        data: { cartId: 'cart-1', variantId: 'var-1', quantity: 2 },
      });
      expect(result.subtotal).toBe(300000);
    });

    it('should reject adding own product with 400 CANNOT_BUY_OWN_PRODUCT', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant({
          product: {
            status: ProductStatus.ACTIVE,
            deletedAt: null,
            store: {
              seller: { userId: 'user-1', status: SellerStatus.APPROVED },
            },
          },
        }) as never,
      );

      await expect(
        service.addItem('user-1', { variantId: 'var-1', quantity: 1 }),
      ).rejects.toMatchObject({
        code: ErrorCode.CANNOT_BUY_OWN_PRODUCT,
        status: 400,
      });
    });

    it('should reject inactive or unapproved variant with 400 VARIANT_NOT_AVAILABLE', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant({ isActive: false }) as never,
      );

      await expect(
        service.addItem('user-1', { variantId: 'var-1', quantity: 1 }),
      ).rejects.toMatchObject({
        code: ErrorCode.VARIANT_NOT_AVAILABLE,
        status: 400,
      });
    });

    it('should reject when cart already has 50 distinct items', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant() as never,
      );
      prisma.cart.upsert.mockResolvedValue({ id: 'cart-1' } as never);
      prisma.cartItem.findUnique.mockResolvedValue(null);
      prisma.cartItem.count.mockResolvedValue(MAX_CART_ITEMS);

      await expect(
        service.addItem('user-1', { variantId: 'var-1', quantity: 1 }),
      ).rejects.toMatchObject({
        code: ErrorCode.CART_LIMIT_REACHED,
        status: 400,
      });
    });

    it('should reject with 409 INSUFFICIENT_STOCK when cumulative quantity exceeds stock', async () => {
      prisma.productVariant.findUnique.mockResolvedValue(
        makeVariant({ inventory: { quantity: 4 } }) as never,
      );
      prisma.cart.upsert.mockResolvedValue({ id: 'cart-1' } as never);
      prisma.cartItem.findUnique.mockResolvedValue({
        id: 'ci-1',
        quantity: 3,
      } as never);

      await expect(
        service.addItem('user-1', { variantId: 'var-1', quantity: 2 }),
      ).rejects.toMatchObject({
        code: ErrorCode.INSUFFICIENT_STOCK,
        status: 409,
        details: [{ variantId: 'var-1', requested: 5, available: 4 }],
      });
    });
  });

  describe('updateItem', () => {
    it('should throw 404 CART_ITEM_NOT_FOUND when item belongs to another user (IDOR)', async () => {
      prisma.cartItem.findFirst.mockResolvedValue(null);

      await expect(
        service.updateItem('user-2', 'ci-1', { quantity: 1 }),
      ).rejects.toMatchObject({
        code: ErrorCode.CART_ITEM_NOT_FOUND,
        status: 404,
      });
    });

    it('should throw 409 INSUFFICIENT_STOCK when requested quantity exceeds stock', async () => {
      prisma.cartItem.findFirst.mockResolvedValue({
        id: 'ci-1',
        variantId: 'var-1',
        variant: {
          isActive: true,
          inventory: { quantity: 2 },
          product: {
            status: ProductStatus.ACTIVE,
            deletedAt: null,
            store: { seller: { status: SellerStatus.APPROVED } },
          },
        },
      } as never);

      await expect(
        service.updateItem('user-1', 'ci-1', { quantity: 3 }),
      ).rejects.toMatchObject({
        code: ErrorCode.INSUFFICIENT_STOCK,
        status: 409,
      });
    });

    it('should update item quantity and return cart', async () => {
      prisma.cartItem.findFirst.mockResolvedValue({
        id: 'ci-1',
        variantId: 'var-1',
        variant: {
          isActive: true,
          inventory: { quantity: 10 },
          product: {
            status: ProductStatus.ACTIVE,
            deletedAt: null,
            store: { seller: { status: SellerStatus.APPROVED } },
          },
        },
      } as never);
      prisma.cartItem.update.mockResolvedValue({ id: 'ci-1' } as never);
      prisma.cart.findUnique.mockResolvedValue({
        id: 'cart-1',
        items: [makeCartItemRecord({ quantity: 4 })],
      } as never);

      const result = await service.updateItem('user-1', 'ci-1', {
        quantity: 4,
      });
      expect(result.itemCount).toBe(4);
    });
  });

  describe('removeItem & clearCart', () => {
    it('should throw 404 CART_ITEM_NOT_FOUND when deleting missing or foreign item', async () => {
      prisma.cartItem.findFirst.mockResolvedValue(null);

      await expect(service.removeItem('user-2', 'ci-1')).rejects.toMatchObject({
        code: ErrorCode.CART_ITEM_NOT_FOUND,
        status: 404,
      });
    });

    it('should delete item and return updated cart', async () => {
      prisma.cartItem.findFirst.mockResolvedValue({ id: 'ci-1' } as never);
      prisma.cartItem.delete.mockResolvedValue({ id: 'ci-1' } as never);
      prisma.cart.findUnique.mockResolvedValue({
        id: 'cart-1',
        items: [],
      } as never);

      const result = await service.removeItem('user-1', 'ci-1');
      expect(result).toEqual({ itemCount: 0, subtotal: 0, groups: [] });
    });

    it('should clear all items in user cart', async () => {
      prisma.cart.findUnique.mockResolvedValue({ id: 'cart-1' } as never);
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 2 });

      await service.clearCart('user-1');

      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { cartId: 'cart-1' },
      });
    });
  });
});
