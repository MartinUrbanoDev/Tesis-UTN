import TablaHabitaciones from '@/components/TablaHabitaciones';
import './habitaciones.css';

export default function HabitacionesPage() {
  return (
    <main className="pagina">
      <h1 className="titulo">Habitaciones</h1>
      <p className="subtitulo">Estado actual de las habitaciones y departamentos</p>
      <TablaHabitaciones />
    </main>
  );
}
