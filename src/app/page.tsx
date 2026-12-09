import Link from 'next/link';
import './inicio.css';

// Pantalla de inicio: accesos agrupados.
// Con reserva: se confirma con una seña del 30 % y el ingreso se hace desde la reserva.
const BLOQUES = [
  {
    titulo: 'Sin reserva (llegada directa)',
    detalle: '',
    secciones: [
      {
        href: '/habitaciones',
        titulo: 'Habitaciones',
        descripcion: 'Estado de cada habitación y departamento. Alta, edición y cambios de estado.',
      },
      {
        href: '/huespedes',
        titulo: 'Huéspedes',
        descripcion: 'Buscar por DNI. Si ya está registrado, se muestran sus datos.',
      },
    ],
  },
  {
    titulo: 'Con reserva',
    detalle: 'Se confirma con una seña del 30 %. Si no se paga en 48 horas, la reserva vence.',
    secciones: [
      {
        href: '/reservas',
        titulo: 'Reservas',
        descripcion: 'Nueva reserva, disponibilidad por fechas, seña y saldo, ingreso desde la reserva y cancelación.',
      },
    ],
  },
];

export default function Home() {
  return (
    <main className="inicio">
      <h1>Hostería ATEP</h1>
      <p className="inicio-subtitulo">Sistema de gestión · Tafí del Valle</p>

      {BLOQUES.map((bloque) => (
        <section key={bloque.titulo} className="inicio-bloque">
          <h2 className="inicio-bloque-titulo">{bloque.titulo}</h2>
          {bloque.detalle && <p className="inicio-bloque-detalle">{bloque.detalle}</p>}

          <div className="inicio-tarjetas">
            {bloque.secciones.map((s) => (
              <Link key={s.href} href={s.href} className="inicio-tarjeta">
                <h2>{s.titulo}</h2>
                <p>{s.descripcion}</p>
                <span>Entrar →</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
