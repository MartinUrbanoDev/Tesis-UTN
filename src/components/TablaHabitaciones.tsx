'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Habitacion, EstadoHabitacion } from '@/data/habitaciones';
import { TRANSICIONES, MINUTOS_LIMPIEZA, MINUTOS_CORRECCION, estadosParaCorregir } from '@/reglas/habitaciones';
import FormHabitacion from '@/components/FormHabitaciones';

// Texto que se muestra para cada estado (RN03)
const ETIQUETAS: Record<EstadoHabitacion, string> = {
  LIBRE: 'Libre',
  OCUPADA: 'Ocupada',
  EN_LIMPIEZA: 'En limpieza',
  CLAUSURADA: 'Clausurada',
};

// Atajos del encabezado: un acceso directo por estado, con la cantidad entre paréntesis
const ATAJOS: { estado: EstadoHabitacion; texto: string }[] = [
  { estado: 'LIBRE', texto: 'Disponibles' },
  { estado: 'OCUPADA', texto: 'Ocupadas' },
  { estado: 'EN_LIMPIEZA', texto: 'En limpieza' },
  { estado: 'CLAUSURADA', texto: 'Clausuradas' },
];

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
  // Momento en que se cargó la lista (los minutos de cada habitación son de ese momento)
  const [cargadoEn, setCargadoEn] = useState<number | null>(null);
  // RN21: reservas futuras de una habitación recién clausurada, que hay que reubicar
  const [aReubicar, setAReubicar] = useState<{ id: number; cliente: string; fechaEntrada: string }[]>([]);
  // Estado elegido en los atajos del encabezado (null = se ven todas)
  const [filtro, setFiltro] = useState<EstadoHabitacion | null>(null);
  // Corrección de un cambio registrado por error (sección 3.5)
  const [corrigiendo, setCorrigiendo] = useState<{ habitacion: Habitacion; destino: EstadoHabitacion } | null>(null);
  const [errorCorreccion, setErrorCorreccion] = useState<string | null>(null);
  // Aviso antes del check-out si la estadía todavía debe plata (solo aviso, no bloquea)
  const [salidaConDeuda, setSalidaConDeuda] = useState<{
    habitacion: Habitacion;
    responsable: string;
    falta: number;
    enlace: string;
  } | null>(null);

  // Vuelve a pedir la lista (se usa después de guardar o cambiar un estado)
  async function cargar() {
    try {
      const respuesta = await fetch('/api/habitaciones', { cache: 'no-store' });
      const json = await respuesta.json();
      if (!respuesta.ok) throw new Error(json.error ?? 'No se pudieron cargar las habitaciones');
      setLista(json.datos);
      setCargadoEn(Date.now());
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
        setCargadoEn(Date.now());
      })
      .catch((e) => setError(e.message))
      .finally(() => setCargando(false));
  }, []);

  // Atajo desde Cobros o desde una reserva (/habitaciones?ver=1,5&de=Nombre):
  // se muestran solo esas habitaciones, resaltadas, para registrar la salida sin buscarlas.
  const [soloIds, setSoloIds] = useState<number[] | null>(null);
  const [soloDe, setSoloDe] = useState('');
  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);
    const ids = (parametros.get('ver') ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return;
    const leer = setTimeout(() => {
      setSoloIds(ids);
      setSoloDe(parametros.get('de') ?? '');
    }, 0);
    return () => clearTimeout(leer);
  }, []);

  // Al tocar un atajo de estado se sale del modo "solo la habitación de…":
  // el atajo muestra todas las habitaciones de ese estado (las mismas que cuenta el número).
  function elegirAtajo(estado: EstadoHabitacion | null) {
    if (soloIds !== null) {
      verTodas();
      setFiltro(estado);
      return;
    }
    setFiltro(estado === null || filtro === estado ? null : estado);
  }

  function verTodas() {
    setSoloIds(null);
    setSoloDe('');
    window.history.replaceState(null, '', '/habitaciones');
  }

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

  // Minutos desde el último cambio de estado. La base los calcula al cargar la lista
  // (minutosEnEstado) y acá se les suma el tiempo que pasó desde esa carga.
  function minutosEnEstado(habitacion: Habitacion): number {
    const desdeLaCarga = ahora !== null && cargadoEn !== null ? (ahora - cargadoEn) / 60000 : 0;
    return Number(habitacion.minutosEnEstado ?? 0) + Math.max(0, desdeLaCarga);
  }

  // Minutos que faltan para cumplir la hora de limpieza (RN05: son 60 minutos).
  // null si no está en limpieza; 0 si ya se cumplió la hora.
  function minutosRestantes(habitacion: Habitacion): number | null {
    if (habitacion.estado !== 'EN_LIMPIEZA' || ahora === null) return null;
    return Math.min(MINUTOS_LIMPIEZA, Math.max(0, Math.ceil(MINUTOS_LIMPIEZA - minutosEnEstado(habitacion))));
  }

  // Hora (HH:MM) en la que termina la limpieza
  function horaFinLimpieza(faltan: number): string {
    if (ahora === null) return '';
    return new Date(ahora + faltan * 60000).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  }

  // Habitaciones que ya cumplieron la hora y esperan que el encargado confirme (RN05)
  const limpiezaCumplida = lista.filter((h) => minutosRestantes(h) === 0);

  // Cantidad de habitaciones en cada estado, para los atajos
  const cantidad = (estado: EstadoHabitacion) => lista.filter((h) => h.estado === estado).length;

  // Estados a los que se puede volver al corregir: los que, según la tabla de la sección 3.5,
  // pueden pasar al estado actual. OCUPADA no se ofrece: solo se llega con un check-in.
  function opcionesCorreccion(habitacion: Habitacion): EstadoHabitacion[] {
    return estadosParaCorregir(habitacion.estado).filter((e) => e !== 'OCUPADA');
  }

  // El botón "Corregir" aparece solo dentro de los 15 minutos siguientes al último cambio.
  // Una habitación ocupada tiene huéspedes: ese cambio vino de un check-in y no se corrige desde el panel.
  function puedeCorregir(habitacion: Habitacion): boolean {
    if (ahora === null || habitacion.estado === 'OCUPADA') return false;
    return minutosEnEstado(habitacion) <= MINUTOS_CORRECCION && opcionesCorreccion(habitacion).length > 0;
  }

  function abrirCorreccion(habitacion: Habitacion) {
    setErrorCorreccion(null);
    setCorrigiendo({ habitacion, destino: opcionesCorreccion(habitacion)[0] });
  }

  async function confirmarCorreccion(e: React.FormEvent) {
    e.preventDefault();
    if (!corrigiendo) return;
    setErrorCorreccion(null);
    try {
      const respuesta = await fetch(`/api/habitaciones/${corrigiendo.habitacion.id}/corregir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: corrigiendo.destino }),
      });
      const json = await respuesta.json();
      if (!respuesta.ok) {
        setErrorCorreccion(json.error ?? 'No se pudo corregir el cambio.');
        return;
      }
      setCorrigiendo(null);
      setAviso(`${nombreLargo(corrigiendo.habitacion)}: ${json.mensaje ?? 'cambio corregido.'}`);
      await cargar();
    } catch {
      setErrorCorreccion('No se pudo conectar con el servidor.');
    }
  }

  // Lo que se muestra en la tabla según el atajo elegido
  const visibles = (soloIds !== null ? lista.filter((h) => soloIds.includes(h.id)) : lista).filter(
    (h) => filtro === null || h.estado === filtro
  );

  // Registra el check-out (POST /api/salida): cierra la estadía y pasa la habitación a limpieza (RN15)
  // Antes del check-out se consulta si la estadía todavía debe plata.
  // Si debe, solo se AVISA (con un atajo para ir a cobrar); el encargado puede registrar la salida igual.
  async function registrarSalida(habitacion: Habitacion) {
    setAviso(null);
    try {
      const respuesta = await fetch(`/api/habitaciones/${habitacion.id}/deuda`, { cache: 'no-store' });
      const json = await respuesta.json();
      const d = json.datos;
      if (respuesta.ok && d && d.falta > 0) {
        setSalidaConDeuda({
          habitacion,
          responsable: d.responsable ?? 'El huésped',
          falta: Number(d.falta),
          enlace: d.idReserva ? `/reservas/${d.idReserva}` : '/cobros',
        });
        return;
      }
    } catch {
      // Si no se pudo consultar la deuda, se sigue con la confirmación normal
    }
    if (!confirm(`¿Registrar la salida de la ${nombreLargo(habitacion)}? Se cierra la estadía de sus huéspedes.`)) {
      return;
    }
    await ejecutarSalida(habitacion);
  }

  async function ejecutarSalida(habitacion: Habitacion) {
    setSalidaConDeuda(null);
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
      setAReubicar(destino === 'CLAUSURADA' ? json.reservasAReubicar ?? [] : []);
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
      {/* Viene de un atajo: se muestra solo la habitación de ese huésped */}
      {soloIds !== null && (
        <p className="aviso aviso-atajo">
          Mostrando {soloIds.length === 1 ? 'la habitación' : 'las habitaciones'}
          {soloDe ? ` de ${soloDe}` : ''}. Para el check-out tocá <b>Registrar salida</b>.{' '}
          <button type="button" className="boton boton-secundario" onClick={verTodas}>
            Ver todas
          </button>
        </p>
      )}

      {/* Encabezado: accesos directos a cada estado con su cantidad */}
      <div className="atajos">
        {ATAJOS.map((a) => (
          <button
            key={a.estado}
            className={`atajo ${a.estado}${filtro === a.estado ? ' activo' : ''}`}
            onClick={() => elegirAtajo(a.estado)}
          >
            {a.texto} ({cantidad(a.estado)})
          </button>
        ))}
        {filtro !== null && (
          <button className="atajo todas" onClick={() => elegirAtajo(null)}>
            Ver todas ({lista.length})
          </button>
        )}
      </div>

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

      {/* RN21: si se clausura una habitación con reservas futuras, el encargado debe reubicarlas */}
      {aReubicar.length > 0 && (
        <div className="aviso">
          ⚠ La habitación clausurada tiene reservas futuras. Reubicalas en otra habitación:
          <ul style={{ margin: '6px 0 0 18px' }}>
            {aReubicar.map((r) => (
              <li key={r.id}>
                <Link href={`/reservas/${r.id}`}>
                  Reserva N° {r.id} · {r.cliente} · entrada {r.fechaEntrada.split('-').reverse().join('/')}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {lista.length === 0 ? (
        <p>Todavía no hay habitaciones cargadas.</p>
      ) : visibles.length === 0 ? (
        <p>No hay habitaciones en ese estado.</p>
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
            {visibles.map((habitacion) => {
              const faltan = minutosRestantes(habitacion);

              return (
                <tr
                  key={habitacion.id}
                  className={`${habitacion.estado}${soloIds?.includes(habitacion.id) ? ' fila-resaltada' : ''}`}
                >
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
                      <div className="estado-detalle">
                        En limpieza · faltan {faltan} min (lista a las {horaFinLimpieza(faltan)})
                      </div>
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
                    {puedeCorregir(habitacion) && (
                      <button
                        className="boton boton-secundario"
                        title="Deshacer un cambio de estado registrado por error"
                        onClick={() => abrirCorreccion(habitacion)}
                      >
                        Corregir
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {/* Aviso: la estadía todavía debe plata. Se puede ir a cobrar o registrar la salida igual. */}
      {salidaConDeuda && (
        <div className="modal-fondo">
          <div className="modal">
            <h2>Todavía hay saldo pendiente</h2>
            <p>
              <b>{salidaConDeuda.responsable}</b> todavía debe{' '}
              <b>${salidaConDeuda.falta.toLocaleString('es-AR')}</b> de su estadía en la{' '}
              {nombreLargo(salidaConDeuda.habitacion)}.
            </p>
            <p>¿Querés cobrarle antes o registrar la salida igual?</p>
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="boton boton-secundario" onClick={() => setSalidaConDeuda(null)}>
                Volver
              </button>
              <Link className="boton boton-secundario" href={salidaConDeuda.enlace}>
                Ir a cobrar
              </Link>
              <button
                type="button"
                className="boton boton-peligro"
                onClick={() => ejecutarSalida(salidaConDeuda.habitacion)}
              >
                Registrar salida igual
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ventana para corregir un cambio de estado registrado por error (sección 3.5) */}
      {corrigiendo && (
        <div className="modal-fondo">
          <form className="modal" onSubmit={confirmarCorreccion}>
            <h2>Corregir cambio · {nombreLargo(corrigiendo.habitacion)}</h2>
            <p>
              Ahora está <b>{ETIQUETAS[corrigiendo.habitacion.estado].toLowerCase()}</b>. Elegí el estado en el que tenía
              que quedar. Solo se puede corregir dentro de los {MINUTOS_CORRECCION} minutos siguientes al cambio.
            </p>
            <div className="campos" style={{ gridTemplateColumns: '1fr' }}>
              <label>
                Volver a
                <select
                  value={corrigiendo.destino}
                  onChange={(e) => setCorrigiendo({ ...corrigiendo, destino: e.target.value as EstadoHabitacion })}
                >
                  {opcionesCorreccion(corrigiendo.habitacion).map((estado) => (
                    <option key={estado} value={estado}>
                      {ETIQUETAS[estado]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {errorCorreccion && <p className="aviso" style={{ marginTop: 10 }}>{errorCorreccion}</p>}
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="boton boton-secundario" onClick={() => setCorrigiendo(null)}>
                Volver
              </button>
              <button type="submit" className="boton">
                Confirmar corrección
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}