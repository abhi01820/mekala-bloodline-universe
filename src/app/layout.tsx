import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-serif",
});

export const metadata: Metadata = {
  title: "Our Family Tree — Lachamaiah & Shivamma Heritage",
  description:
    "Collaborative family tree starting from Generation 1 ancestors Lachamaiah + Shivamma. All suggested edits are securely reviewed and approved by the administrator.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${playfair.variable}`}>
      <body className="font-sans bg-[#F9DAE9] text-heritage-900 antialiased overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
