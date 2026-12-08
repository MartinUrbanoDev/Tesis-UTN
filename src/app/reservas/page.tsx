import { redirect } from 'next/navigation';

// Sección de reservas: se completa en la ampliación del sistema.
// Mientras tanto, redirige al inicio.
export default function ReservasPage() {
  redirect('/');
}