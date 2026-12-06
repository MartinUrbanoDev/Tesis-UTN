import Link from 'next/link';
import './inicio.css';

// Pantalla de inicio: accesos a cada parte del sistema
const SECCIONES = [
  {
    href: '/habitaciones',
    titulo: 'Habitaciones',
    descripcion: 'Estado de cada habitación y departamento. Alta, edición y cambios de estado.',
  },
  {
    href: '/ingreso',
    titulo: 'Registrar ingreso',
    descripcion: 'Check-in de huéspedes: responsable, fecha de salida y habitación de cada uno.',
  },
  {
    href: '/huespedes',
    titulo: 'Huéspedes',
    descripcion: 'Buscar por DNI. Si ya está registrado, se muestran sus datos.',
  },
];

export default function Home() {
  return (
    <main className="inicio">
      <h1>Hostería ATEP</h1>
      <p className="inicio-subtitulo">Sistema de gestión · Tafí del Valle</p>

      <div className="inicio-tarjetas">
        {SECCIONES.map((s) => (
          <Link key={s.href} href={s.href} className="inicio-tarjeta">
            <h2>{s.titulo}</h2>
            <p>{s.descripcion}</p>
            <span>Entrar →</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
