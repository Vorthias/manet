// Wat dit doet: de buitenkant van de MANET-site (http://localhost:3001). De app zelf staat in src/werkruimte/app.tsx
// en blijft staan als je van scherm wisselt; elk adres (/, /taken, /scanner ...) laat alleen een ander scherm zien.
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Start } from "./start";
import "./globals.css";

export const metadata: Metadata = {
  title: "MANET",
  description: "Groothandel, magazijn en transport",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f6a73" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="nl">
      <body className="manet">
        <Start />
        {children}
      </body>
    </html>
  );
}
