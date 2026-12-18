"use client";

import {
  ArrowRight,
  BadgePercent,
  BatteryCharging,
  Bookmark,
  BookOpen,
  Cable,
  ChartLine,
  ChevronLeft,
  ChevronRight,
  Gift,
  Headphones,
  Library,
  type LucideIcon,
  PackageCheck,
  Pause,
  Play,
  Shirt,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import {
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { getSafeRedirect } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";
import type { BannerTheme, PublicBanner } from "@/types/admin";

/**
 * Carousel banner quảng cáo trên trang chủ, tự chuyển slide mỗi 6 giây.
 *
 * - Nội dung do Admin quản lý ở `/admin/banners` (API `GET /api/banners`); trang chủ
 *   truyền danh sách vào qua `banners`.
 * - Banner không có ảnh dựng bằng nền gradient + bộ icon theo `theme`: không làm
 *   chậm LCP (NFR-02). Banner có ảnh phủ thêm lớp tối để chữ trắng vẫn đọc được.
 * - Tự dừng khi rê chuột vào, khi focus bàn phím vào bên trong và khi tab bị ẩn;
 *   không tự chạy nếu người dùng bật "giảm chuyển động". Luôn có nút
 *   Tạm dừng/Tiếp tục (WCAG 2.2.2). Chỉ có một banner thì không có nút điều khiển.
 */

/** Gradient nền và icon theo kiểu. Chữ trắng phải đạt tương phản ≥ 4.5:1 trên cả hai đầu màu. */
export const BANNER_THEMES: Record<
  BannerTheme,
  { background: string; icons: [LucideIcon, LucideIcon, LucideIcon] }
> = {
  TECH: {
    background: "from-zinc-950 to-zinc-700",
    icons: [Headphones, BatteryCharging, Cable],
  },
  FASHION: {
    background: "from-rose-800 to-pink-800",
    icons: [Shirt, ShoppingBag, Sparkles],
  },
  BOOKS: {
    background: "from-amber-900 to-orange-800",
    icons: [BookOpen, Bookmark, Library],
  },
  SELLER: {
    background: "from-emerald-900 to-teal-800",
    icons: [Store, PackageCheck, ChartLine],
  },
  PROMO: {
    background: "from-indigo-950 to-violet-800",
    icons: [Gift, Tag, BadgePercent],
  },
};

const AUTOPLAY_MS = 6000;
const SWIPE_THRESHOLD_PX = 40;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function subscribeNothing() {
  return () => {};
}

export function PromoBanner({ banners }: { banners: PublicBanner[] }) {
  const count = banners.length;
  const [active, setActive] = useState(0);
  // null = người dùng chưa bấm nút: tự chạy, trừ khi bật giảm chuyển động.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const swipeStartX = useRef<number | null>(null);

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    () => false,
  );
  const pageVisible = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => true,
  );
  // true sau khi hydrate: E2E đợi cờ này trước khi bấm nút điều khiển.
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );

  const hasControls = count > 1;
  const playing = playChoice ?? !reducedMotion;
  const running =
    hasControls && playing && !hovered && !keyboardFocused && pageVisible;

  // Đặt lại hẹn giờ mỗi lần đổi slide, nên sau khi bấm chuyển tay
  // vẫn có đủ AUTOPLAY_MS để đọc slide mới.
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(
      () => setActive((current) => (current + 1) % count),
      AUTOPLAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [running, active, count]);

  const goTo = (index: number) => setActive(((index % count) + count) % count);

  if (count === 0) return null;

  const togglePlaying = () => {
    // Bấm "Tiếp tục" là yêu cầu rõ ràng: chạy lại dù focus đang ở trong carousel.
    if (!playing) setKeyboardFocused(false);
    setPlayChoice(!playing);
  };

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    // Chỉ dừng khi focus bằng bàn phím; click chuột không bật :focus-visible.
    if (event.target.matches(":focus-visible")) setKeyboardFocused(true);
  };

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
      setKeyboardFocused(false);
    }
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") swipeStartX.current = event.clientX;
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipeStartX.current;
    swipeStartX.current = null;
    if (start === null) return;
    const deltaX = event.clientX - start;
    if (!hasControls || Math.abs(deltaX) < SWIPE_THRESHOLD_PX) return;
    goTo(active + (deltaX < 0 ? 1 : -1));
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Chương trình nổi bật"
      data-testid="home-promo-banner"
      data-ready={hydrated}
      className="relative overflow-hidden rounded-2xl text-white"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <div
        className="grid touch-pan-y"
        aria-live={running ? "off" : "polite"}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          swipeStartX.current = null;
        }}
      >
        {banners.map((banner, index) => {
          const isActive = index === active;
          const theme = BANNER_THEMES[banner.theme] ?? BANNER_THEMES.PROMO;
          return (
            <div
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} / ${count}: ${banner.title}`}
              aria-hidden={!isActive}
              inert={!isActive}
              data-testid={`home-promo-slide-${index}`}
              data-active={isActive}
              className={cn(
                "relative isolate col-start-1 row-start-1 flex flex-col justify-center overflow-hidden bg-gradient-to-br px-6 pt-8 transition-opacity duration-700 ease-out motion-reduce:transition-none md:px-10 md:pt-10",
                hasControls ? "pb-20" : "pb-8 md:pb-10",
                theme.background,
                isActive ? "z-10 opacity-100" : "pointer-events-none opacity-0",
              )}
            >
              {banner.imageUrl ? (
                <>
                  <Image
                    src={banner.imageUrl}
                    alt=""
                    fill
                    priority={index === 0}
                    sizes="(min-width: 1280px) 1200px, 100vw"
                    className="-z-20 object-cover"
                  />
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-black/80 via-black/55 to-black/25"
                  />
                </>
              ) : null}
              <div
                aria-hidden
                className="pointer-events-none absolute -top-20 -right-16 -z-10 size-64 rounded-full bg-white/10 blur-2xl"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute -bottom-28 left-1/3 -z-10 size-72 rounded-full bg-white/5 blur-3xl"
              />

              <div className="flex flex-col gap-8 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-xl space-y-3">
                  {banner.eyebrow ? (
                    <p className="text-xs font-semibold tracking-widest text-white/85 uppercase">
                      {banner.eyebrow}
                    </p>
                  ) : null}
                  <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
                    {banner.title}
                  </h2>
                  {banner.description ? (
                    <p className="text-sm text-white/90 md:text-base">
                      {banner.description}
                    </p>
                  ) : null}
                  <Button
                    asChild
                    size="lg"
                    className="mt-2 bg-white text-zinc-900 hover:bg-white/90"
                  >
                    <Link
                      href={getSafeRedirect(banner.linkUrl)}
                      data-testid={`home-promo-cta-${index}`}
                    >
                      {banner.ctaLabel}
                      <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                </div>

                {banner.imageUrl ? null : (
                  <div
                    aria-hidden
                    className="hidden shrink-0 grid-cols-3 gap-3 sm:grid"
                  >
                    {theme.icons.map((Icon, iconIndex) => (
                      <div
                        key={iconIndex}
                        className={cn(
                          "flex size-16 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15 md:size-20",
                          iconIndex === 1 && "-translate-y-3",
                        )}
                      >
                        <Icon className="size-7 md:size-9" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {hasControls ? (
        <div className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-4 px-6 pb-5 md:px-10">
          <div
            role="group"
            aria-label="Chọn banner"
            className="flex items-center"
          >
            {banners.map((banner, index) => (
              <button
                key={banner.id}
                type="button"
                aria-label={`Banner ${index + 1}: ${banner.title}`}
                aria-current={index === active ? "true" : undefined}
                data-testid={`home-promo-dot-${index}`}
                onClick={() => goTo(index)}
                className="group flex h-6 min-w-6 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                    index === active
                      ? "w-6 bg-white"
                      : "w-1.5 bg-white/50 group-hover:bg-white/80",
                  )}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <ControlButton
              label="Banner trước"
              testId="home-promo-prev"
              onClick={() => goTo(active - 1)}
            >
              <ChevronLeft className="size-4" />
            </ControlButton>
            <ControlButton
              label={
                playing
                  ? "Tạm dừng tự chuyển banner"
                  : "Tiếp tục tự chuyển banner"
              }
              testId="home-promo-toggle"
              onClick={togglePlaying}
            >
              {playing ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )}
            </ControlButton>
            <ControlButton
              label="Banner sau"
              testId="home-promo-next"
              onClick={() => goTo(active + 1)}
            >
              <ChevronRight className="size-4" />
            </ControlButton>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ControlButton({
  label,
  testId,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
      className="flex size-8 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/20 transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
    >
      {children}
    </button>
  );
}
