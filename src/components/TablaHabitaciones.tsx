'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Habitacion, EstadoHabitacion } from '@/data/habitaciones';
import { TRANSICIONES, MINUTOS_LIMPIEZA } from '@/reglas/habitaciones';
import FormHabitacion from '@/components/FormHabitaciones';

// Texto que se muestra para cada estado (RN03)
const ETIQUETAS: Record<EstadoHabitacion, string> = {
  LIBRE: 'Libre',
  OCUPADA: 'Ocupada',
  EN_LIMPIEZA: 'En limpieza',
  CLAUSURADA: 'Clausurada',
};

// Texto de cada botón según el cambio de estado (sección 3.5)
function textoBoton(origen: EstadoHabitacion, destino: EstadoHabitacion): string {
  if (destino === 'CLAUSURADA') return 'Clausurar';
  if (origen === 'LIBRE' && destino === 'OCUPADA') return 'Registrar ingreso';
  if (origen === 'OCUPADA' && destino === 'EN_LIMPIEZA') return 'Registrar salida';
  if (origen === 'EN_LIMPIEZA' && destino === 'LIBRE') return 'Confirmar limpieza';
  if (origen === 'CLAUSURADA' && destino === 'EN_LIMPIEZA') return 'Rehabilitar';
  return ETIQUETAS[destino];
}

// Arma el texto de las camas, por ejemplo "2 simples + 1 cucheta"
function textoCamas(habitacion: Habitacion): string {
  const partes: string[] = [];
  const plural = (n: number, palabra: string) => `${n} ${palabra}${n === 1 ? '' : 's'}`;

  if (habitacion.camasMatrimoniales > 0) partes.push(plural(habitacion.camasMatrimoniales, 'matrimonial'));
  if (habitacion.camasSimples > 0) partes.push(plural(habitacion.camasSimples, 'simple'));
  if (habitacion.cuchetas > 0) partes.push(plural(habitacion.cuchetas, 'cucheta'));

  return partes.join(' + ');
}

// Plazas: simple = 1, matrimonial = 2, cucheta = 2 (RN01)
function plazas(habitacion: Habitacion): number {
  return habitacion.camasSimples + habitacion.camasMatrimoniales * 2 + habitacion.cuchetas * 2;
}

// Muestra "Depto 5" para departamentos y "101" para habitaciones
function nombre(habitacion: Habitacion): string {
  return habitacion.tipo === 'DEPARTAMENTO' ? `Depto ${habitacion.numero}` : `${habitacion.numero}`;
}

function nombreLargo(habitacion: Habitacion): string {
  return habitacion.tipo === 'DEPARTAMENTO' ? `Depto ${habitacion.numero}` : `Habitación ${habitacion.numero}`;
}

export default function TablaHabitaciones() {
  const router = useRouter();
  const [lista, setLista] = useState<Habitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<number | null>(null);
  // null = formulario cerrado, 'nueva' = alta, o la habitación que se está editando
  const [formulario, setFormulario] = useState<'nueva' | Habitacion | null>(null);
  // Hora actual, para calcular la hora de limpieza (RN05). Se actualiza cada 30 segundos.
  const [ahora, setAhora] = useState<number | null>(null);

  // Vuelve a pedir la lista (se usa después de guardar o cambiar un estado)
  async function cargar() {
    try {
      const respuesta = await fetch('/api/habitaciones', { cache: 'no-store' });
      const json = await respuesta.json();
      if (!respuesta.ok) throw new Error(json.error ?? 'No se pudieron cargar las habitaciones');
      setLista(json.datos);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Cuando se abre la página, pide las habitaciones a la API
  useEffect(() => {
    fetch('/api/habitaciones', { cache: 'no-store' })
      .then((respuesta) => respuesta.json().then((json) => ({ ok: respuesta.ok, json })))
      .then(({ ok, json }) => {
        if (!ok) throw new Error(json.error ?? 'No se pudieron cargar las habitaciones');
        setLista(json.datos);
      })
      .catch((e) => setError(e.message))
      .finally(() => setCargando(false));
  }, []);

  // Reloj del panel: toma la hora al abrir y la actualiza cada 30 segundos
  useEffect(() => {
    const actualizar = () => setAhora(Date.now());
    const primera = setTimeout(actualizar, 0);
    const intervalo = setInterval(actualizar, 30000);
    return () => {
      clearTimeout(primera);
      clearInterval(intervalo);
    };
  }, []);

  // Minutos que faltan para cumplir la hora de limpieza (RN05).
  // null si no está en limpieza; 0 si ya se cumplió la hora.
  function minutosRestantes(habitacion: Habitacion): number | null {
    if (habitacion.estado !== 'EN_LIMPIEZA' || ahora === null) return null;
    const transcurridos = (ahora - new Date(habitacion.fechaHoraUltimoCambio).getTime()) / 60000;
    return Math.max(0, Math.ceil(MINUTOS_LIMPIEZA - transcurridos));
  }

  // Habitaciones que ya cumplieron la hora y esperan que el encargado confirme (RN05)
  const limpiezaCumplida = lista.filter((h) => minutosRestantes(h) === 0);

  // Registra el check-out (POST /api/salida): cierra la estadía y pasa la habitación a limpieza (RN15)
  async function registrarSalida(habitacion: Habitacion) {
    if (!confirm(`¿Registrar la salida de la ${nombreLargo(habitacion)}? Se cierra la estadía de sus huéspedes.`)) {
      return;
    }

    setEnviando(habitacion.id);
    setAviso(null);

    try {
      const respuesta = await fetch('/api/salida', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idHabitacion: habitacion.id }),
      });
      const json = await respuesta.json();

      if (!respuesta.ok) {
        setAviso(json.error ?? 'No se pudo registrar la salida.');
        return;
      }

      setAviso(json.mensaje ?? 'Salida registrada.');
      await cargar();
    } catch {
      setAviso('No se pudo conectar con el servidor.');
    } finally {
      setEnviando(null);
    }
  }

  // Cambia el estado con la API (PATCH /api/habitaciones/[id]/estado).
  // Las reglas de la sección 3.5 y la hora de limpieza (RN05) también las controla el back.
  async function cambiarEstado(habitacion: Habitacion, destino: EstadoHabitacion) {
    // Ocupar una habitación es registrar el ingreso de sus huéspedes:
    // una habitación está ocupada solo si tiene una estadía abierta
    if (habitacion.estado === 'LIBRE' && destino === 'OCUPADA') {
      router.push(`/ingreso?habitacion=${habitacion.id}`);
      return;
    }

    // La salida es el check-out (RN15)
    if (habitacion.estado === 'OCUPADA' && destino === 'EN_LIMPIEZA') {
      await registrarSalida(habitacion);
      return;
    }

    if (
      destino === 'CLAUSURADA' &&
      !confirm(`¿Seguro que querés clausurar la ${nombreLargo(habitacion)}? No se va a poder ocupar hasta rehabilitarla.`)
    ) {
      return;
    }

    setEnviando(habitacion.id);
    setAviso(null);

    try {
      const respuesta = await fetch(`/api/habitaciones/${habitacion.id}/estado`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: destino }),
      });
      const json = await respuesta.json();

      if (!respuesta.ok) {
        setAviso(json.error ?? 'No se pudo cambiar el estado');
        return;
      }

      setAviso(`${nombreLargo(habitacion)}: ahora está ${ETIQUETAS[destino].toLowerCase()}.`);
      await cargar();
    } catch {
      setAviso('No se pudo conectar con el servidor.');
    } finally {
      setEnviando(null);
    }
  }

  if (cargando) return <p>Cargando habitaciones…</p>;
  if (error) return <p className="aviso">{error}</p>;

  return (
    <>
      <div className="barra">
        {formulario === null && (
          <button className="boton" onClick={() => setFormulario('nueva')}>
            + Nueva habitación
          </button>
        )}
      </div>

      {formulario !== null && (
        <FormHabitacion
          key={formulario === 'nueva' ? 'nueva' : formulario.id}
          habitacion={formulario === 'nueva' ? undefined : formulario}
          onCancelar={() => setFormulario(null)}
          onGuardada={async (mensaje) => {
            setFormulario(null);
            setAviso(mensaje);
            await cargar();
          }}
        />
      )}

      {/* Aviso: ya se cumplió la hora de limpieza, el encargado tiene que confirmar (RN05) */}
      {limpiezaCumplida.length > 0 && (
        <p className="aviso">
          ⚠ {limpiezaCumplida.map(nombreLargo).join(', ')}{' '}
          {limpiezaCumplida.length === 1 ? 'ya cumplió' : 'ya cumplieron'} la hora de limpieza. Confirmá si{' '}
          {limpiezaCumplida.length === 1 ? 'está lista' : 'están listas'}.
        </p>
      )}

      {aviso && <p className="aviso">{aviso}</p>}

      {lista.length === 0 ? (
        <p>Todavía no hay habitaciones cargadas.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>N°</th>
              <th>Tipo</th>
              <th>Ubicación</th>
              <th>Camas</th>
              <th>Capacidad</th>
              <th>Precio</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((habitacion) => {
              const faltan = minutosRestantes(habitacion);

              return (
                <tr key={habitacion.id} className={habitacion.estado}>
                  <td>{nombre(habitacion)}</td>
                  <td>{habitacion.tipo === 'DEPARTAMENTO' ? 'Departamento' : 'Habitación'}</td>
                  <td>{habitacion.ubicacion}</td>
                  <td>{textoCamas(habitacion)}</td>
                  <td>{plazas(habitacion)} pers.</td>
                  <td>
                    {habitacion.precioBase != null
                      ? `$${Number(habitacion.precioBase).toLocaleString('es-AR')}`
                      : '-'}
                  </td>
                  <td>
                    <span className="etiqueta">{ETIQUETAS[habitacion.estado]}</span>
                    {faltan !== null && faltan > 0 && (
                      <div className="estado-detalle">No disponible – en limpieza · faltan {faltan} min</div>
                    )}
                    {faltan === 0 && <div className="estado-detalle">Limpieza cumplida</div>}
                  </td>
                  <td>
                    {TRANSICIONES[habitacion.estado].map((destino) => {
                      // Durante la hora de limpieza no se puede pasar a libre (RN05)
                      const esperandoLimpieza =
                        habitacion.estado === 'EN_LIMPIEZA' && destino === 'LIBRE' && faltan !== 0;

                      return (
                        <button
                          key={destino}
                          className={destino === 'CLAUSURADA' ? 'boton boton-secundario' : 'boton'}
                          disabled={enviando === habitacion.id || esperandoLimpieza}
                          title={
                            esperandoLimpieza && faltan !== null
                              ? `Faltan ${faltan} min para terminar la limpieza`
                              : undefined
                          }
                          onClick={() => cambiarEstado(habitacion, destino)}
                        >
                          {textoBoton(habitacion.estado, destino)}
                        </button>
                      );
                    })}
                    <button className="boton boton-secundario" onClick={() => setFormulario(habitacion)}>
                      Editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}