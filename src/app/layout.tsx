import type { Metadata } from "next";
import { Instrument_Serif, Inter } from "next/font/google";

import { RoomStudioProvider } from "@/components/RoomStudioContext";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-instrument-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Dovetail | Anti-Chat Room Studio",
  description: "Turn a room photo into an editorial, shoppable board with verified live prices",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${instrumentSerif.variable}`}>
      <body className="bg-[#FAF8F5] font-sans text-[#1C1917] antialiased">
        <RoomStudioProvider>{children}</RoomStudioProvider>
      </body>
    </html>
  );
}
