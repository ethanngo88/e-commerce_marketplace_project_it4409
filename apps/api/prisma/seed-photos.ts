/**
 * Ảnh thật cho sản phẩm seed, lấy từ Unsplash (https://unsplash.com/license):
 * được dùng miễn phí, kể cả cho mục đích thương mại, không cần xin phép. Chỉ chọn
 * ảnh thuộc giấy phép miễn phí (không dùng ảnh Unsplash+), và tránh ảnh có logo hay
 * chữ thương hiệu thật, vì sản phẩm seed là hàng không thương hiệu.
 *
 * Ảnh được nhúng thẳng từ CDN `images.unsplash.com` (Unsplash khuyến khích hotlink
 * thay vì tải về), cắt vuông 800x800 bằng tham số URL. Ghi công tác giả theo
 * `author`: trang tác giả là https://unsplash.com/@<author>.
 */
export interface SeedPhoto {
  /** Phần sau `photo-` trong URL CDN của Unsplash. */
  id: string;
  /** Username Unsplash của tác giả. */
  author: string;
}

export const SEED_PHOTO_SIZE = 800;

export function unsplashPhotoUrl(photo: SeedPhoto): string {
  return `https://images.unsplash.com/photo-${photo.id}?auto=format&fit=crop&w=${SEED_PHOTO_SIZE}&h=${SEED_PHOTO_SIZE}&q=80`;
}

/** Ảnh của từng sản phẩm seed theo slug, ảnh đầu tiên là ảnh đại diện. */
export const SEED_PRODUCT_PHOTOS: Record<string, SeedPhoto[]> = {
  // An Fashion
  'ao-thun-cotton-basic': [
    { id: '1581655353564-df123a1eb820', author: 'uyk' },
    { id: '1521572163474-6864f9cf17ab', author: 'anomaly' },
  ],
  'ao-thun-oversize-co-tron': [
    { id: '1571455786673-9d9d6c194f90', author: 'jibarox' },
    { id: '1618328198676-499703032285', author: '20skid_' },
  ],
  'ao-so-mi-oxford-dai-tay': [
    { id: '1603252110481-7ba873bf42ab', author: 'nimblemade' },
    { id: '1604695573706-53170668f6a6', author: 'rapitaihor' },
  ],
  'ao-polo-pique': [
    { id: '1671438118097-479e63198629', author: 'mediamodifier' },
    { id: '1720514496161-914011a9ee02', author: 'blueeyeaa' },
  ],
  'ao-khoac-gio-hai-lop': [
    { id: '1571867424485-369464ed33cc', author: 'dafidvor' },
    { id: '1775663067430-eb57f3eb1bee', author: 'tomarquize' },
  ],
  'ao-khoac-denim': [
    { id: '1611312449408-fcece27cdbb7', author: 'smokthebikini' },
    { id: '1614699745279-2c61bd9d46b5', author: 'isthatbrock' },
  ],
  'quan-jean-slim-fit': [
    { id: '1714143136372-ddaf8b606da7', author: 'blueeyeaa' },
    { id: '1714143136367-7bb68f3f0669', author: 'blueeyeaa' },
  ],
  'quan-kaki-chinos': [
    { id: '1473966968600-fa801b869a1a', author: 'reddfrancisco' },
    { id: '1796922332378-a8015567742b', author: 'victoraugusto_melo' },
  ],
  'quan-short-the-thao': [
    { id: '1695918425489-6c56df5eff9b', author: 'adamcdav' },
    { id: '1789110519919-ac034e2a0986', author: 'enginakyurt' },
  ],
  'giay-sneaker-trang': [
    { id: '1718802312665-d8219d8c64ed', author: 'uxsj_ph' },
    { id: '1780824947013-dc7e01284025', author: 'jordanhouxu' },
  ],
  'giay-tay-da-bo': [
    { id: '1614253429340-98120bd6d753', author: 'noahsmith' },
    { id: '1603191659812-ee978eeeef76', author: 'garg_monaal' },
  ],
  'vay-hoa-nhi-dang-xoe': [
    { id: '1502868354157-ec2edd2a1651', author: 'tamarabellis' },
    { id: '1517970640957-23d07d5ed08c', author: 'hannaholinger' },
  ],
  'dam-cong-so-co-vuong': [
    { id: '1789110853239-56a3f1f2142e', author: 'enginakyurt' },
    { id: '1560535733-540e0b0068b9', author: 'napats' },
  ],
  'ao-thun-nu-croptop': [
    { id: '1673925205809-601b5a22eb61', author: 'h_hydorn' },
    { id: '1784979195655-b0563683a389', author: 'thisismcfollis' },
  ],
  'ao-so-mi-lua-nu': [
    { id: '1761117228880-df2425bd70da', author: 'silkser' },
    { id: '1761121317492-57feee4fc674', author: 'silkser' },
  ],
  'ao-len-co-lo': [
    { id: '1574201635302-388dd92a4c3f', author: 'valnastudio' },
    { id: '1715176531842-7ffda4acdfa9', author: 'wildannr_a' },
  ],
  'tui-tote-canvas': [
    { id: '1574365569389-a10d488ca3fb', author: 'brandomakesbranding' },
    { id: '1544816155-12df9643f363', author: 'kellysikkema' },
  ],
  'tui-deo-cheo-da-pu': [
    { id: '1620786514684-ff35b5aae55e', author: 'maryamnemati' },
    { id: '1760624294514-ca40aafe3d96', author: 'laticoleathers' },
  ],

  // Bình Minh Tech
  'dien-thoai-nova-x': [
    { id: '1585060544812-6b45742d762f', author: 'vojtechbruzek' },
    { id: '1612442443556-09b5b309e637', author: 'adrien' },
  ],
  'dien-thoai-lumen-a5': [
    { id: '1598327105666-5b89351aff97', author: 'shiwa_id' },
    { id: '1535312833541-9fb671a581b0', author: 'olianayda' },
  ],
  'tai-nghe-bluetooth-chong-on': [
    { id: '1505740420928-5e560c06d30e', author: 'cdx2' },
    { id: '1505740106531-4243f3831c78', author: 'cdx2' },
  ],
  'tai-nghe-nhet-tai-co-day': [
    { id: '1742570922875-e5a60e950307', author: 'americanaez225' },
    { id: '1632835746204-22f652dac3af', author: 'behy_studio' },
  ],
  'tai-nghe-gaming-rgb': [
    { id: '1610041321327-b794c052db27', author: 'uusaez' },
    { id: '1560419015-7c427e8ae5ba', author: 'frdx' },
  ],
  'sac-nhanh-20w-usb-c': [
    { id: '1770417999831-1c070eb628e6', author: 'americanaez225' },
    { id: '1770417999483-e5a313b33468', author: 'americanaez225' },
  ],
  'cap-usb-c-to-usb-c': [
    { id: '1619459072761-496c0812331b', author: 'marcusurbenz' },
    { id: '1615086169217-83e1c06c9f4f', author: 'mishaalzahed' },
  ],
  'pin-sac-du-phong-10000mah': [
    { id: '1760708825913-65a50b3dc39b', author: 'zelebb' },
    { id: '1566554738544-d962991c3fee', author: 'ziontech' },
  ],
  'noi-chien-khong-dau-5l': [
    { id: '1745846664210-756817e1b19c', author: 'blinky264' },
    { id: '1751262444163-a25a66cd2011', author: 'taingo' },
  ],
  'bo-dao-inox-5-mon': [
    { id: '1577398628388-516477602b3b', author: 'nate_dumlao' },
    { id: '1704895291272-771ce83efa76', author: 'blendarchive' },
  ],
  'binh-giu-nhiet-500ml': [
    { id: '1610399809302-f1dd7ec33187', author: 'bluewaterglobe' },
    { id: '1591345299642-13726d9c80c1', author: 'chaurasia' },
  ],
  'den-ngu-go-de-ban': [
    { id: '1769255119650-f658d3dbc397', author: 'bhautik_patel3' },
    { id: '1770816855458-f2eb88247058', author: 'linhquach' },
  ],
  'tranh-canvas-phong-canh': [
    { id: '1583766432613-4e668f167f3f', author: 'biancablah' },
    { id: '1758366278768-0afef0775383', author: 'anniespratt' },
  ],
  'cay-xanh-mini-de-ban': [
    { id: '1509423350716-97f9360b4e09', author: 'stephanieharvey' },
    { id: '1509069575671-3df40ce5307c', author: 'scottwebb' },
  ],
  'tieu-thuyet-mua-ha-cuoi-cung': [
    { id: '1495446815901-a7297e633e8d', author: 'tomhermans' },
    { id: '1766250423719-4041f462bbb5', author: 'jasminnb' },
  ],
  'tap-truyen-ngan-pho-cu': [
    { id: '1781629784120-3c0cc98b233f', author: 'emxspr' },
    { id: '1610116306796-6fea9f4fae38', author: 'gulfergin_01' },
  ],
  'sach-quan-ly-thoi-gian-hieu-qua': [
    { id: '1632772998001-cc9bf6f7c852', author: '2hmedia' },
    { id: '1541140911322-98afe66ea6da', author: 'jessbaileydesigns' },
  ],
  'sach-giao-tiep-tu-tin': [
    { id: '1519764340700-3db40311f21e', author: 'thoughtcatalog' },
    { id: '1758565811465-4c64744b898a', author: '___atmos' },
  ],
};
