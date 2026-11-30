import { habitaciones, Habitacion } from '@/data/habitaciones';
import './habitaciones.css';

// Texto que se muestra para cada estado (RN03)
const ETIQUETAS = {
  LIBRE: 'Libre',
  OCUPADA: 'Ocupada',
  EN_LIMPIEZA: 'En limpieza',
  CLAUSURADA: 'Clausurada',
};

// Arma el texto de las camas, por ejemplo "2 simples + 1 cucheta"
function textoCamas(habitacion: Habitacion): string {
  const partes: string[] = [];
  const plural = (n: number, palabra: string) => `${n} ${palabra}${n === 1 ? '' : 's'}`;

  if (habitacion.camasMatrimoniales > 0) partes.push(plural(habitacion.camasMatrimoniales, 'matrimonial'));
  if (habitacion.camasSimples > 0) partes.push(plural(habitacion.camasSimples, 'simple'));
  if (habitacion.cuchetas > 0) partes.push(plural(habitacion.cuchetas, 'cucheta'));

  return partes.join(' + ');
}

// Calcula las plazas: simple = 1, matrimonial = 2, cucheta = 2
function plazas(habitacion: Habitacion): number {
  return (
    habitacion.camasSimples +
    habitacion.camasMatrimoniales * 2 +
    habitacion.cuchetas * 2
  );
}

// Muestra "Depto 5" para departamentos y "101" para habitaciones
function nombre(habitacion: Habitacion): string {
  if (habitacion.tipo === 'DEPARTAMENTO') {
    return `Depto ${habitacion.numero}`;
  }
  return `${habitacion.numero}`;
}

export default function HabitacionesPage() {
  return (
    <main className="pagina">
      <h1 className="titulo">Habitaciones</h1>
      <p className="subtitulo">Estado actual de las habitaciones y departamentos</p>

      <table className="tabla">
        <thead>
          <tr>
            <th>N°</th>
            <th>Tipo</th>
            <th>Ubicación</th>
            <th>Camas</th>
            <th>Capacidad</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {habitaciones.map((habitacion) => (
            <tr key={habitacion.id} className={habitacion.estado}>
              <td>{nombre(habitacion)}</td>
              <td>{habitacion.tipo === 'DEPARTAMENTO' ? 'Departamento' : 'Habitación'}</td>
              <td>{habitacion.ubicacion}</td>
              <td>{textoCamas(habitacion)}</td>
              <td>{plazas(habitacion)} pers.</td>
              <td>
                <span className="etiqueta">{ETIQUETAS[habitacion.estado]}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}