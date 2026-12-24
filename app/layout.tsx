import type { Metadata, Viewport } from 'next';
import { Inter, Noto_Sans_JP } from 'next/font/google';
import './globals.css';
import PartnerMarquee from '@/components/PartnerMarquee';

// Apple端末では SF Pro / ヒラギノ（システム書体）を優先。
// それ以外（Windows・Android）では、近い印象の Inter（英数字）と Noto Sans JP（日本語）を使う
const latin = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-latin',
});

const jp = Noto_Sans_JP({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jp',
  preload: false,
});

export const metadata: Metadata = {
  title: 'まちきっぷ｜登別の会社・お店・イベントに会いに行く｜外山企画',
  description:
    'まちきっぷは、登別の会社・お店・イベントに会いに行く理由を、3つのきっぷにしてLINEに届けます。求人を3行で読んで匿名で質問し、職場見学に申し込めます。ライブに入場すると、協賛するお店のクーポンが使えます。',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f5f5f7',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={`${latin.variable} ${jp.variable}`}>
      <body>
        {/* まちきっぷ パートナーズの横スクロール（管理画面では出さない） */}
        <PartnerMarquee />
        {children}
      </body>
    </html>
  );
}
