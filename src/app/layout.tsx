import type { Metadata } from "next";
import Menu from "@/components/Menu";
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
      <body>
        <Menu />
        {children}
      </body>
    </html>
  );
}
