import type { Metadata } from "next";
import { Suspense } from "react";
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
        {/* El menú lee la ruta actual (usePathname), que solo se conoce al abrir la página:
            con cacheComponents, Next pide que vaya dentro de <Suspense> para no bloquear el resto. */}
        <Suspense fallback={null}>
          <Menu />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
