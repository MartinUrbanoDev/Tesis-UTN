
import type { Metadata } from "next";
import "./global.css";

export const metadata: Metadata = {
  title: "Hostería ATEP",
  description: "Sistema de gestión de hostería",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}

