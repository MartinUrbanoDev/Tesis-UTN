'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

// Barra de menú. No se muestra en el login: sin sesión no se ven las pantallas del sistema.
export default function Menu() {
  const ruta = usePathname();
  const router = useRouter();

  if (ruta === '/login') return null;

  async function cerrarSesion() {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <nav className="menu">
      <Link href="/" className="menu-logo">Hostería ATEP</Link>
      <div className="menu-links">
        <Link href="/habitaciones">Habitaciones</Link>
        <Link href="/ingreso">Registrar ingreso</Link>
        <Link href="/huespedes">Huéspedes</Link>
        <button className="menu-salir" onClick={cerrarSesion}>Cerrar sesión</button>
      </div>
    </nav>
  );
}
