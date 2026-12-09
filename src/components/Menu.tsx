'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

// Barra de menú, en el orden en que trabaja el encargado:
// panel → reserva → cobro → consulta de huéspedes.
// El ingreso (check-in) se hace desde el panel (habitación libre) o desde la reserva confirmada.
// No se muestra en el login: sin sesión no se ven las pantallas del sistema.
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
        <Link href="/reservas">Reservas</Link>
        <Link href="/cobros">Cobros</Link>
        <Link href="/huespedes">Huéspedes</Link>
        <button className="menu-salir" onClick={cerrarSesion}>Cerrar sesión</button>
      </div>
    </nav>
  );
}
