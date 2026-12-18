import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Role } from '../src/common/auth/auth-user';
import { NotificationType } from '../src/common/events/domain-events';
import {
  PaymentMethod,
  ProductStatus,
  SellerStatus,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { configureApp } from '../src/setup-app';
import {
  cleanCommerceDatabase,
  createTestAddress,
  createTestCategory,
  createTestProduct,
  createTestSellerWithStore,
  createTestUser,
  ensureRoles,
  signAccessToken,
} from './helpers/test-db';

interface MessageBody {
  id: string;
  senderRole: 'CUSTOMER' | 'SELLER';
  body: string;
  createdAt: string;
  product: { id: string; name: string; isAvailable: boolean } | null;
  order: { orderId: string; sellerOrderCode: string } | null;
}

describe('Follow shop & Chat API Real-DB Integration (e2e)', () => {
  jest.setTimeout(60_000);

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let jwt: JwtService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanCommerceDatabase(prisma);
    }
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await cleanCommerceDatabase(prisma);
    await ensureRoles(prisma);
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newCustomer(email: string, fullName = 'Khách Hàng') {
    const user = await createTestUser(prisma, {
      email,
      fullName,
      roles: [Role.CUSTOMER],
    });
    const address = await createTestAddress(prisma, user.id);
    const token = await signAccessToken(jwt, user, [Role.CUSTOMER]);
    return { user, address, token };
  }

  async function seedScenario() {
    const category = await createTestCategory(prisma, {
      name: 'Thời trang',
      slug: 'thoi-trang',
    });
    const seller1 = await createTestSellerWithStore(prisma, {
      email: 'seller1@test.local',
      storeName: 'Shop An',
      storeSlug: 'shop-an',
    });
    const seller2 = await createTestSellerWithStore(prisma, {
      email: 'seller2@test.local',
      storeName: 'Shop Bình',
      storeSlug: 'shop-binh',
    });
    const product1 = await createTestProduct(prisma, {
      storeId: seller1.store.id,
      categoryId: category.id,
      name: 'Áo thun cotton',
      slug: 'ao-thun-cotton',
      price: 150000,
      stock: 20,
      sku: 'AT-01',
    });
    const product2 = await createTestProduct(prisma, {
      storeId: seller2.store.id,
      categoryId: category.id,
      name: 'Quần jean nam',
      slug: 'quan-jean-nam',
      price: 250000,
      stock: 20,
      sku: 'QJ-01',
    });
    const admin = await createTestUser(prisma, {
      email: 'admin@test.local',
      fullName: 'Quản trị',
      roles: [Role.ADMIN],
    });
    const sellerRoles = [Role.CUSTOMER, Role.SELLER];

    return {
      category,
      seller1,
      seller2,
      product1,
      product2,
      customer: await newCustomer('customer@test.local', 'Nguyễn Văn Khách'),
      adminToken: await signAccessToken(jwt, admin, [Role.ADMIN]),
      seller1Token: await signAccessToken(jwt, seller1.user, sellerRoles),
      seller2Token: await signAccessToken(jwt, seller2.user, sellerRoles),
    };
  }

  /** Listener thông báo chạy sau khi API đã trả lời: đợi tới khi đủ số bản ghi. */
  async function waitForNotifications(userId: string, expected: number) {
    for (let i = 0; i < 40; i++) {
      const count = await prisma.notification.count({
        where: { userId, type: NotificationType.STORE_NEW_PRODUCT },
      });
      if (count >= expected) {
        return count;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return prisma.notification.count({
      where: { userId, type: NotificationType.STORE_NEW_PRODUCT },
    });
  }

  describe('follow shop', () => {
    it('follows and unfollows idempotently and keeps every counter in sync', async () => {
      const ctx = await seedScenario();
      const token = ctx.customer.token;

      const before = await http()
        .get('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);
      expect(before.body.data).toEqual({
        storeId: ctx.seller1.store.id,
        following: false,
        followerCount: 0,
        isOwnStore: false,
      });

      const ownStatus = await http()
        .get('/api/follows/stores/shop-an')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(ownStatus.body.data.isOwnStore).toBe(true);

      await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);
      const again = await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);
      expect(again.body.data).toMatchObject({
        following: true,
        followerCount: 1,
      });
      expect(
        await prisma.storeFollow.count({
          where: { storeId: ctx.seller1.store.id },
        }),
      ).toBe(1);

      const store = await http().get('/api/stores/shop-an').expect(200);
      expect(store.body.data.followerCount).toBe(1);

      const mine = await http()
        .get('/api/follows/stores')
        .set(auth(token))
        .expect(200);
      expect(mine.body.meta.total).toBe(1);
      expect(mine.body.data[0]).toMatchObject({
        id: ctx.seller1.store.id,
        slug: 'shop-an',
        productCount: 1,
        followerCount: 1,
      });

      const followers = await http()
        .get('/api/seller/followers')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(followers.body.meta.total).toBe(1);
      expect(followers.body.data[0]).toEqual({
        userId: ctx.customer.user.id,
        fullName: 'Nguyễn Văn Khách',
        avatarUrl: null,
        followedAt: expect.any(String),
      });
      // Seller chỉ thấy tên và ảnh, không thấy email của người theo dõi.
      expect(JSON.stringify(followers.body)).not.toContain(
        'customer@test.local',
      );

      const overview = await http()
        .get('/api/seller/stats/overview')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(overview.body.data.followerCount).toBe(1);

      const otherShop = await http()
        .get('/api/seller/followers')
        .set(auth(ctx.seller2Token))
        .expect(200);
      expect(otherShop.body.meta.total).toBe(0);

      const off = await http()
        .delete('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);
      expect(off.body.data).toMatchObject({
        following: false,
        followerCount: 0,
      });
      await http()
        .delete('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);
    });

    it('rejects following your own store, unknown or unapproved stores, and non-customers', async () => {
      const ctx = await seedScenario();

      const own = await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(ctx.seller1Token))
        .expect(400);
      expect(own.body.error.code).toBe('CANNOT_FOLLOW_OWN_STORE');

      const unknown = await http()
        .put('/api/follows/stores/khong-ton-tai')
        .set(auth(ctx.customer.token))
        .expect(404);
      expect(unknown.body.error.code).toBe('STORE_NOT_FOUND');

      await createTestSellerWithStore(prisma, {
        email: 'pending@test.local',
        storeName: 'Shop Chờ Duyệt',
        storeSlug: 'shop-cho-duyet',
        status: SellerStatus.PENDING,
      });
      await http()
        .put('/api/follows/stores/shop-cho-duyet')
        .set(auth(ctx.customer.token))
        .expect(404);

      await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(ctx.adminToken))
        .expect(403);
      await http().put('/api/follows/stores/shop-an').expect(401);
    });

    it('lets the customer unfollow a suspended store, which leaves the followed list', async () => {
      const ctx = await seedScenario();
      await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(ctx.customer.token))
        .expect(200);
      await prisma.seller.update({
        where: { id: ctx.seller1.seller.id },
        data: { status: SellerStatus.SUSPENDED },
      });

      const list = await http()
        .get('/api/follows/stores')
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(list.body.data).toHaveLength(0);

      await http()
        .delete('/api/follows/stores/shop-an')
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(await prisma.storeFollow.count()).toBe(0);
    });

    it('lists only products of followed stores, with and without a text search', async () => {
      const ctx = await seedScenario();
      const token = ctx.customer.token;

      const none = await http()
        .get('/api/follows/products')
        .set(auth(token))
        .expect(200);
      expect(none.body.meta.total).toBe(0);

      await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(token))
        .expect(200);

      const all = await http()
        .get('/api/follows/products')
        .set(auth(token))
        .expect(200);
      expect(all.body.data.map((p: { slug: string }) => p.slug)).toEqual([
        'ao-thun-cotton',
      ]);

      const search = await http()
        .get('/api/follows/products')
        .query({ q: 'ao thun' })
        .set(auth(token))
        .expect(200);
      expect(search.body.meta.total).toBe(1);

      const otherShopSearch = await http()
        .get('/api/follows/products')
        .query({ q: 'quan jean' })
        .set(auth(token))
        .expect(200);
      expect(otherShopSearch.body.meta.total).toBe(0);

      // Danh sách công khai không bị ảnh hưởng.
      const publicList = await http().get('/api/products').expect(200);
      expect(publicList.body.meta.total).toBe(2);
    });

    it('notifies followers once when a product is published for the first time', async () => {
      const ctx = await seedScenario();
      const outsider = await newCustomer('outsider@test.local');
      await http()
        .put('/api/follows/stores/shop-an')
        .set(auth(ctx.customer.token))
        .expect(200);

      const draft = await createTestProduct(prisma, {
        storeId: ctx.seller1.store.id,
        categoryId: ctx.category.id,
        name: 'Váy hoa nhí',
        slug: 'vay-hoa-nhi',
        price: 320000,
        stock: 5,
        sku: 'VH-01',
        status: ProductStatus.DRAFT,
      });

      const setStatus = (status: string) =>
        http()
          .patch(`/api/seller/products/${draft.id}/status`)
          .set(auth(ctx.seller1Token))
          .send({ status })
          .expect(200);

      await setStatus('ACTIVE');
      expect(await waitForNotifications(ctx.customer.user.id, 1)).toBe(1);

      const notification = await prisma.notification.findFirstOrThrow({
        where: { userId: ctx.customer.user.id },
      });
      expect(notification).toMatchObject({
        type: NotificationType.STORE_NEW_PRODUCT,
        title: 'Shop An vừa đăng sản phẩm mới',
        data: {
          productId: draft.id,
          productSlug: 'vay-hoa-nhi',
          storeId: ctx.seller1.store.id,
          storeSlug: 'shop-an',
        },
      });
      const stored = await prisma.product.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(stored.publishedAt).toBeInstanceOf(Date);

      // Ẩn rồi đăng bán lại: không báo lần nữa.
      await setStatus('HIDDEN');
      await setStatus('ACTIVE');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(
        await prisma.notification.count({
          where: { type: NotificationType.STORE_NEW_PRODUCT },
        }),
      ).toBe(1);
      expect(
        await prisma.notification.count({
          where: { userId: outsider.user.id },
        }),
      ).toBe(0);
    });
  });

  describe('chat', () => {
    async function openConversation(token: string, storeId: string) {
      const res = await http()
        .post('/api/conversations')
        .set(auth(token))
        .send({ storeId })
        .expect(200);
      return res.body.data as { id: string };
    }

    function send(path: string, token: string, body: Record<string, unknown>) {
      return http().post(path).set(auth(token)).send(body);
    }

    it('runs a full exchange between customer and seller with unread counters', async () => {
      const ctx = await seedScenario();
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      const reopened = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      expect(reopened.id).toBe(conversation.id);
      expect(await prisma.conversation.count()).toBe(1);

      // Cuộc chưa có tin nào chưa hiện trong hộp thư của shop.
      const emptyInbox = await http()
        .get('/api/seller/conversations')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(emptyInbox.body.meta.total).toBe(0);

      const first = await send(
        `/api/conversations/${conversation.id}/messages`,
        ctx.customer.token,
        { body: '  Shop ơi, áo còn size M không?  ' },
      ).expect(201);
      expect(first.body.data).toMatchObject({
        senderRole: 'CUSTOMER',
        body: 'Shop ơi, áo còn size M không?',
        product: null,
        order: null,
      });

      const sellerUnread = await http()
        .get('/api/seller/conversations/unread-count')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(sellerUnread.body.data).toEqual({ conversations: 1, messages: 1 });

      const inbox = await http()
        .get('/api/seller/conversations')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(inbox.body.data[0]).toMatchObject({
        id: conversation.id,
        customer: { fullName: 'Nguyễn Văn Khách' },
        store: { slug: 'shop-an', isActive: true },
        lastMessagePreview: 'Shop ơi, áo còn size M không?',
        unreadCount: 1,
      });

      // Người gửi không tự thấy tin của mình là chưa đọc.
      const customerUnread = await http()
        .get('/api/conversations/unread-count')
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(customerUnread.body.data).toEqual({
        conversations: 0,
        messages: 0,
      });

      await http()
        .post(`/api/seller/conversations/${conversation.id}/read`)
        .set(auth(ctx.seller1Token))
        .expect(200);
      const afterRead = await http()
        .get('/api/seller/conversations/unread-count')
        .set(auth(ctx.seller1Token))
        .expect(200);
      expect(afterRead.body.data.messages).toBe(0);

      const reply = await send(
        `/api/seller/conversations/${conversation.id}/messages`,
        ctx.seller1Token,
        { body: 'Còn bạn nhé!' },
      ).expect(201);
      expect(reply.body.data.senderRole).toBe('SELLER');

      const customerList = await http()
        .get('/api/conversations')
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(customerList.body.data[0]).toMatchObject({
        id: conversation.id,
        unreadCount: 1,
        lastMessagePreview: 'Còn bạn nhé!',
      });

      // Polling: chỉ trả tin mới hơn mốc client đang có.
      const polled = await http()
        .get(`/api/conversations/${conversation.id}/messages`)
        .query({ after: first.body.data.createdAt })
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(polled.body.data.messages.map((m: MessageBody) => m.body)).toEqual(
        ['Còn bạn nhé!'],
      );
      expect(polled.body.data.hasMore).toBe(false);

      const nothingNew = await http()
        .get(`/api/conversations/${conversation.id}/messages`)
        .query({ after: reply.body.data.createdAt })
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(nothingNew.body.data.messages).toHaveLength(0);
    });

    it('pages history backwards without gaps or duplicates', async () => {
      const ctx = await seedScenario();
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      for (let i = 1; i <= 5; i++) {
        await send(
          `/api/conversations/${conversation.id}/messages`,
          ctx.customer.token,
          { body: `Tin ${i}` },
        ).expect(201);
      }

      const path = `/api/conversations/${conversation.id}/messages`;
      const latest = await http()
        .get(path)
        .query({ limit: 2 })
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(latest.body.data.messages.map((m: MessageBody) => m.body)).toEqual(
        ['Tin 4', 'Tin 5'],
      );
      expect(latest.body.data.hasMore).toBe(true);

      const older = await http()
        .get(path)
        .query({ limit: 2, before: latest.body.data.messages[0].createdAt })
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(older.body.data.messages.map((m: MessageBody) => m.body)).toEqual([
        'Tin 2',
        'Tin 3',
      ]);

      const oldest = await http()
        .get(path)
        .query({ limit: 2, before: older.body.data.messages[0].createdAt })
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(oldest.body.data.messages.map((m: MessageBody) => m.body)).toEqual(
        ['Tin 1'],
      );
      expect(oldest.body.data.hasMore).toBe(false);

      const both = await http()
        .get(path)
        .query({
          before: latest.body.data.messages[0].createdAt,
          after: latest.body.data.messages[0].createdAt,
        })
        .set(auth(ctx.customer.token))
        .expect(400);
      expect(both.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('gives messages sent at the same moment strictly increasing timestamps', async () => {
      const ctx = await seedScenario();
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );

      await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          i % 2 === 0
            ? send(
                `/api/conversations/${conversation.id}/messages`,
                ctx.customer.token,
                { body: `Khách ${i}` },
              ).expect(201)
            : send(
                `/api/seller/conversations/${conversation.id}/messages`,
                ctx.seller1Token,
                { body: `Shop ${i}` },
              ).expect(201),
        ),
      );

      const rows = await prisma.message.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(rows).toHaveLength(10);
      const times = rows.map((row) => row.createdAt.getTime());
      expect(new Set(times).size).toBe(10);

      const stored = await prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      });
      expect(stored.lastMessageAt?.getTime()).toBe(times[times.length - 1]);
    });

    it('attaches products of the store and orders bought from it, and rejects anything else', async () => {
      const ctx = await seedScenario();
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      const path = `/api/conversations/${conversation.id}/messages`;

      const withProduct = await send(path, ctx.customer.token, {
        productId: ctx.product1.id,
      }).expect(201);
      expect(withProduct.body.data).toMatchObject({
        body: '',
        product: {
          id: ctx.product1.id,
          name: 'Áo thun cotton',
          slug: 'ao-thun-cotton',
          minPrice: 150000,
          isAvailable: true,
        },
      });
      expect(
        (
          await prisma.conversation.findUniqueOrThrow({
            where: { id: conversation.id },
          })
        ).lastMessagePreview,
      ).toBe('[Sản phẩm] Áo thun cotton');

      const otherStoreProduct = await send(path, ctx.customer.token, {
        body: 'Cái này thì sao?',
        productId: ctx.product2.id,
      }).expect(400);
      expect(otherStoreProduct.body.error.code).toBe('CHAT_ATTACHMENT_INVALID');

      const draft = await createTestProduct(prisma, {
        storeId: ctx.seller1.store.id,
        categoryId: ctx.category.id,
        name: 'Hàng chưa bán',
        slug: 'hang-chua-ban',
        price: 99000,
        stock: 1,
        sku: 'HC-01',
        status: ProductStatus.DRAFT,
      });
      await send(path, ctx.customer.token, { productId: draft.id }).expect(400);

      // Đơn có hàng của Shop An → được gắn; đơn chỉ có hàng Shop Bình → không.
      const placeOrder = async (variantId: string) => {
        const cart = await http()
          .post('/api/cart/items')
          .set(auth(ctx.customer.token))
          .send({ variantId, quantity: 1 })
          .expect(201);
        const cartItemIds = cart.body.data.groups.flatMap(
          (g: { items: Array<{ id: string }> }) => g.items.map((i) => i.id),
        );
        const res = await http()
          .post('/api/orders')
          .set(auth(ctx.customer.token))
          .send({
            cartItemIds,
            addressId: ctx.customer.address.id,
            paymentMethod: PaymentMethod.COD,
          })
          .expect(201);
        return res.body.data.order as {
          id: string;
          sellerOrders: Array<{ code: string }>;
        };
      };
      const orderAn = await placeOrder(ctx.product1.variants[0].id);
      const orderBinh = await placeOrder(ctx.product2.variants[0].id);

      const withOrder = await send(path, ctx.customer.token, {
        body: 'Đơn này khi nào giao ạ?',
        orderId: orderAn.id,
      }).expect(201);
      expect(withOrder.body.data.order).toMatchObject({
        orderId: orderAn.id,
        sellerOrderCode: orderAn.sellerOrders[0].code,
        status: 'PENDING',
        total: expect.any(Number),
      });

      // Seller thấy cùng thẻ đơn và gắn lại được đơn đó khi trả lời.
      const sellerView = await http()
        .get(`/api/seller/conversations/${conversation.id}/messages`)
        .set(auth(ctx.seller1Token))
        .expect(200);
      const lastSeen = sellerView.body.data.messages.at(-1) as MessageBody;
      expect(lastSeen.order?.sellerOrderCode).toBe(
        orderAn.sellerOrders[0].code,
      );
      await send(
        `/api/seller/conversations/${conversation.id}/messages`,
        ctx.seller1Token,
        { body: 'Shop giao trong 2 ngày', orderId: orderAn.id },
      ).expect(201);

      const wrongOrder = await send(path, ctx.customer.token, {
        orderId: orderBinh.id,
      }).expect(400);
      expect(wrongOrder.body.error.code).toBe('CHAT_ATTACHMENT_INVALID');

      const twoCards = await send(path, ctx.customer.token, {
        productId: ctx.product1.id,
        orderId: orderAn.id,
      }).expect(400);
      expect(twoCards.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('validates message bodies', async () => {
      const ctx = await seedScenario();
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      const path = `/api/conversations/${conversation.id}/messages`;

      for (const body of [{}, { body: '' }, { body: '   ' }, { body: null }]) {
        const res = await send(path, ctx.customer.token, body).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
      await send(path, ctx.customer.token, { body: 'a'.repeat(2001) }).expect(
        400,
      );
      await send(path, ctx.customer.token, {
        body: 'x',
        unknownField: 1,
      }).expect(400);
      await send(path, ctx.customer.token, { body: 'a'.repeat(2000) }).expect(
        201,
      );
      expect(
        (
          await prisma.conversation.findUniqueOrThrow({
            where: { id: conversation.id },
          })
        ).lastMessagePreview,
      ).toHaveLength(120);
    });

    it('keeps conversations private to their customer and store', async () => {
      const ctx = await seedScenario();
      const stranger = await newCustomer('stranger@test.local');
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller1.store.id,
      );
      await send(
        `/api/conversations/${conversation.id}/messages`,
        ctx.customer.token,
        { body: 'Riêng tư' },
      ).expect(201);

      const strangerRead = await http()
        .get(`/api/conversations/${conversation.id}/messages`)
        .set(auth(stranger.token))
        .expect(404);
      expect(strangerRead.body.error.code).toBe('CONVERSATION_NOT_FOUND');
      await send(
        `/api/conversations/${conversation.id}/messages`,
        stranger.token,
        { body: 'Chen ngang' },
      ).expect(404);

      await http()
        .get(`/api/seller/conversations/${conversation.id}`)
        .set(auth(ctx.seller2Token))
        .expect(404);
      await send(
        `/api/seller/conversations/${conversation.id}/messages`,
        ctx.seller2Token,
        { body: 'Shop khác' },
      ).expect(404);

      // Admin không có màn hình đọc chat.
      await http()
        .get(`/api/conversations/${conversation.id}`)
        .set(auth(ctx.adminToken))
        .expect(403);
      await http()
        .get('/api/seller/conversations')
        .set(auth(ctx.adminToken))
        .expect(403);

      await http()
        .get('/api/conversations/not-a-uuid')
        .set(auth(ctx.customer.token))
        .expect(400);
      await http().get('/api/conversations').expect(401);
    });

    it('refuses chats with your own store or unavailable stores', async () => {
      const ctx = await seedScenario();

      const own = await http()
        .post('/api/conversations')
        .set(auth(ctx.seller1Token))
        .send({ storeId: ctx.seller1.store.id })
        .expect(400);
      expect(own.body.error.code).toBe('CANNOT_CHAT_OWN_STORE');

      const pending = await createTestSellerWithStore(prisma, {
        email: 'pending@test.local',
        storeName: 'Shop Chờ',
        storeSlug: 'shop-cho',
        status: SellerStatus.PENDING,
      });
      const notFound = await http()
        .post('/api/conversations')
        .set(auth(ctx.customer.token))
        .send({ storeId: pending.store.id })
        .expect(404);
      expect(notFound.body.error.code).toBe('STORE_NOT_FOUND');

      // Shop bị đình chỉ sau khi đã có cuộc trò chuyện: khách vẫn đọc được, không gửi thêm.
      const conversation = await openConversation(
        ctx.customer.token,
        ctx.seller2.store.id,
      );
      await send(
        `/api/conversations/${conversation.id}/messages`,
        ctx.customer.token,
        { body: 'Xin chào' },
      ).expect(201);
      await prisma.seller.update({
        where: { id: ctx.seller2.seller.id },
        data: { status: SellerStatus.SUSPENDED },
      });

      const detail = await http()
        .get(`/api/conversations/${conversation.id}`)
        .set(auth(ctx.customer.token))
        .expect(200);
      expect(detail.body.data.store.isActive).toBe(false);
      await http()
        .get(`/api/conversations/${conversation.id}/messages`)
        .set(auth(ctx.customer.token))
        .expect(200);
      const blocked = await send(
        `/api/conversations/${conversation.id}/messages`,
        ctx.customer.token,
        { body: 'Còn đó không?' },
      ).expect(400);
      expect(blocked.body.error.code).toBe('CHAT_STORE_UNAVAILABLE');
    });
  });
});
