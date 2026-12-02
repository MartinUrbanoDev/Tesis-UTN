import type { Metadata } from "next";
import Link from "next/link";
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
        <nav className="menu">
          <Link href="/" className="menu-logo">Hostería ATEP</Link>
          <div className="menu-links">
            <Link href="/habitaciones">Habitaciones</Link>
            <Link href="/ingreso">Registrar ingreso</Link>
            <Link href="/huespedes">Huéspedes</Link>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}