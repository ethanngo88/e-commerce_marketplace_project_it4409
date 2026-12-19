import type { Metadata } from "next";
import localFont from "next/font/local";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";
import { Providers } from "./providers";
import "./globals.css";

// Inter, chia sẵn thành hai phần như Google Fonts (src/fonts, giấy phép OFL). Dùng file trong
// repo thay vì `next/font/google` vì hai lý do: `next/font/google` luôn khai báo cả phần
// latin-ext trùng ký tự "đ", "ơ", "₫" với phần tiếng Việt, làm trang tải thừa 85 KB font
// (NFR-02); và build không còn phụ thuộc máy chủ của Google.
const interVietnamese = localFont({
  src: "../fonts/inter-vietnamese-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter-vietnamese",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB",
    },
  ],
});

const interLatin = localFont({
  src: "../fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter-latin",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export const metadata: Metadata = {
  // Cần cho URL tuyệt đối của canonical và thẻ Open Graph (doc 03 mục 7: SEO).
  metadataBase: new URL(siteUrl()),
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "vi_VN",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${interVietnamese.variable} ${interLatin.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
