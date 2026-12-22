import type { Metadata } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ToastProvider } from "@/components/providers/ToastProvider";
import { AuthSessionListener } from "@/components/providers/AuthSessionListener";
import { ThemeProvider } from "@/components/providers/ThemeProvider";

const GA_MEASUREMENT_ID = "G-LNT6X43H6Z";

// Fuente incluida en el proyecto: el build no depende de Google Fonts.
const inter = localFont({
  src: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL
  ? (process.env.NEXT_PUBLIC_SITE_URL.startsWith("http")
    ? process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")
    : `https://${process.env.NEXT_PUBLIC_SITE_URL}`)
  : "https://asambleas.online";

const DEFAULT_TITLE =
  "Asambleas Online Colombia | Votación Ley 675, quórum, poderes y acta digital";
const DEFAULT_DESCRIPTION =
  "Software para asambleas de copropiedad: votación por coeficiente o nominal, verificación de asistencia y quórum en vivo, poderes de representación con auditoría, invitaciones por WhatsApp y QR, acta con sellado en blockchain (OpenTimestamps) y certificados de voto. Pensado para administradores y consejos en Colombia.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | Asambleas Online",
  },
  description: DEFAULT_DESCRIPTION,
  keywords: [
    "asambleas virtuales Colombia",
    "votación propiedad horizontal",
    "Ley 675 votación online",
    "quórum asamblea copropiedad",
    "poderes representación asamblea",
    "acta asamblea digital",
    "votación por coeficiente",
    "asambleas de copropietarios",
    "WhatsApp asamblea",
    "verificación asistencia asamblea",
    "OpenTimestamps acta",
  ],
  openGraph: {
    type: "website",
    locale: "es_CO",
    url: SITE_URL,
    siteName: "Asambleas Online",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [
      {
        url: "/logo.png",
        width: 512,
        height: 512,
        alt: "Asambleas Online - Votaciones Ley 675",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/logo.png"],
  },
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className={`${inter.className} min-w-0 overflow-x-hidden`}>
        <Script id="theme-init" strategy="beforeInteractive">
          {`(function(){try{var k='asambleas_ui_theme';var a='acceso_visual_theme';var v=localStorage.getItem(k)||localStorage.getItem(a);if(v==='light'){document.documentElement.classList.remove('dark');return;}if(v==='dark'){document.documentElement.classList.add('dark');return;}if(window.matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark');else document.documentElement.classList.remove('dark');}catch(e){}})();`}
        </Script>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="gtag-init" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_MEASUREMENT_ID}');
          `}
        </Script>
        <ThemeProvider>
          <ToastProvider>
            <AuthSessionListener />
            {children}
          </ToastProvider>
        </ThemeProvider>
        <Analytics />
        {/* Piloto: retirar SpeedInsights cuando ya no haga falta la métrica */}
        <SpeedInsights />
      </body>
    </html>
  );
}
