import type { Metadata, Viewport } from "next";
import { Golos_Text, Literata } from "next/font/google";
import { LangProvider } from "@/components/LangProvider";
import { Footer, Header } from "@/components/Header";
import { ServiceWorker } from "@/components/ServiceWorker";
import "./globals.css";

// Литературная антиква для заголовков и цифр + гротеск Golos для текста; оба с кириллицей.
const display = Literata({ subsets: ["latin", "cyrillic"], variable: "--font-display", weight: ["400", "600", "800"], style: ["normal", "italic"] });
const body = Golos_Text({ subsets: ["latin", "cyrillic"], variable: "--font-body", weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Yurak — yurak tekshiruvi · проверка сердца",
  description: "Риск для сердца, здоровье сердца и скрытый диабет за 2 минуты — с 18 лет. Без регистрации, данные не покидают устройство.",
  openGraph: { title: "Yurak — yurak tekshiruvi", description: "Yuragingizni 2 daqiqada tekshiring · Проверка сердца за 2 минуты", type: "website" },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#F2ECE1", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz" className={`${display.variable} ${body.variable}`}>
      <body>
        <LangProvider>
          <Header />
          <main>{children}</main>
          <Footer />
          <ServiceWorker />
        </LangProvider>
      </body>
    </html>
  );
}
