'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CANALES, Canal, montoSena, noches, PORCENTAJE_SENA, redondear } from '@/reglas/reservas';
import { fecha, fechaLocal, nombreUnidad, pesos } from '@/lib/formato';
import '../../habitaciones/habitaciones.css';

interface Cliente {
  id: number;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
  correo: string | null;
  esAfiliado: boolean;
}

interface HabitacionDisponible {
  id: number;
  tipo: string;
  numero: number;
  ubicacion: string;
  plazas: number;
  precioBase: number;
  disponible: boolean;
  motivo: string | null;
}

// Mismos colores que el panel de habitaciones: verde si está disponible en esas fechas,
// azul si está clausurada y rojo si ya está reservada u ocupada.
function claseFila(h: HabitacionDisponible): string {
  if (h.disponible) return 'LIBRE';
  return h.motivo?.toLowerCase().includes('clausurada') ? 'CLAUSURADA' : 'OCUPADA';
}

interface Elegida {
  idHabitacion: number;
  cantPersonas: number;
  precioNoche: number;
}

const CLIENTE_VACIO = { dni: '', nombre: '', apellido: '', telefono: '', correo: '', esAfiliado: false };

// Datos que ya tiene el sistema de esa persona como huésped (DER: HUESPED)
interface HuespedConocido {
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
}

// Si la persona está alojada ahora
interface Alojamiento {
  nombre: string;
  habitaciones: string;
  fechaSalida: string;
}

// Resultado de buscar un DNI, guardado mientras se pregunta si quiere otra reserva
interface Busqueda {
  dni: string;
  cliente: Cliente | null;
  huesped: HuespedConocido | null;
  alojamiento: Alojamiento | null;
}

// Nueva reserva (RN09, RN10, RN11, RN19, RN20, RN21, RN23, RN25).
// 1) cliente por DNI; 2) fechas y canal; 3) habitaciones disponibles en esas fechas, personas y precio por noche.
export default function NuevaReservaPage() {
  const router = useRouter();

  // 1. Cliente
  const [dniBuscado, setDniBuscado] = useState('');
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [modalCliente, setModalCliente] = useState<typeof CLIENTE_VACIO | null>(null);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  // La ventana de cliente se completó con los datos que ya tenía como huésped
  const [desdeHuesped, setDesdeHuesped] = useState(false);
  // La persona ya está alojada: se pregunta si quiere hacer otra reserva antes de seguir
  const [preguntaAlojado, setPreguntaAlojado] = useState<Busqueda | null>(null);

  // 2. Fechas y canal
  const [fechaEntrada, setFechaEntrada] = useState('');
  const [fechaSalida, setFechaSalida] = useState('');
  const [canal, setCanal] = useState<Canal | ''>('');
  const [hoy, setHoy] = useState('');

  // 3. Habitaciones
  const [habitaciones, setHabitaciones] = useState<HabitacionDisponible[]>([]);
  const [elegidas, setElegidas] = useState<Elegida[]>([]);
  const [consultando, setConsultando] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Si se llegó desde Clientes (/reservas/nueva?cliente=DNI), se busca ese cliente
  useEffect(() => {
    const dni = new URLSearchParams(window.location.search).get('cliente');
    if (!dni) return;
    fetch(`/api/clientes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' })
      .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
      .then(({ ok, json }) => {
        // Si no es cliente todavía, se abre la ventana completada con sus datos de huésped (si los hay)
        setDniBuscado(dni);
        seguirConCliente({
          dni,
          cliente: ok ? json.datos : null,
          huesped: json.huesped ?? null,
          alojamiento: json.alojamiento ?? null,
        });
      })
      .catch(() => {});
  }, []);

  async function buscarCliente(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const dni = dniBuscado.replace(/[.\s]/g, '').toUpperCase();
    if (!dni) {
      setError('Ingresá el DNI del cliente.');
      return;
    }
    try {
      const r = await fetch(`/api/clientes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' });
      const json = await r.json();
      if (!r.ok && r.status !== 404) {
        setError(json.error ?? 'No se pudo buscar el cliente.');
        return;
      }
      const busqueda: Busqueda = {
        dni,
        cliente: r.ok ? json.datos : null,
        huesped: json.huesped ?? null,
        alojamiento: json.alojamiento ?? null,
      };
      // Si ya está alojada, primero se pregunta si quiere hacer otra reserva
      if (busqueda.alojamiento) setPreguntaAlojado(busqueda);
      else seguirConCliente(busqueda);
    } catch {
      setError('No se pudo conectar con el servidor.');
    }
  }

  // Con el resultado de la búsqueda: si ya es cliente se elige; si no, se abre la ventana para
  // registrarlo, completada con los datos que ya tiene el sistema si alguna vez se alojó.
  function seguirConCliente(busqueda: Busqueda) {
    setPreguntaAlojado(null);
    if (busqueda.cliente) {
      setCliente(busqueda.cliente);
      return;
    }
    setErrorModal(null);
    const h = busqueda.huesped;
    setDesdeHuesped(h !== null);
    setModalCliente({
      ...CLIENTE_VACIO,
      dni: busqueda.dni,
      nombre: h?.nombre ?? '',
      apellido: h?.apellido ?? '',
      telefono: h?.telefono ?? '',
    });
  }

  // RN09: se registra el cliente (puede hacerse antes de su primera reserva)
  async function registrarCliente(e: React.FormEvent) {
    e.preventDefault();
    if (!modalCliente) return;
    setErrorModal(null);
    if (!modalCliente.nombre.trim() || !modalCliente.apellido.trim()) {
      setErrorModal('Nombre y apellido son obligatorios.');
      return;
    }
    try {
      const r = await fetch('/api/clientes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(modalCliente),
      });
      const json = await r.json();
      if ((r.ok || r.status === 409) && json.datos) {
        setCliente(json.datos);
        setModalCliente(null);
      } else setErrorModal(json.error ?? 'No se pudo registrar el cliente.');
    } catch {
      setErrorModal('No se pudo conectar con el servidor.');
    }
  }

  // Consulta qué habitaciones se pueden reservar en esas fechas (RN20, RN21, RN24, RN25)
  async function consultarDisponibilidad() {
    setError(null);
    if (!fechaEntrada || !fechaSalida) {
      setError('Elegí la fecha de entrada y la de salida.');
      return;
    }
    // RN23: la salida tiene que ser posterior a la entrada
    if (fechaSalida <= fechaEntrada) {
      setError('La fecha de salida tiene que ser posterior a la fecha de entrada.');
      return;
    }
    setConsultando(true);
    try {
      const r = await fetch(`/api/disponibilidad?entrada=${fechaEntrada}&salida=${fechaSalida}`, { cache: 'no-store' });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? 'No se pudo consultar la disponibilidad.');
      setHabitaciones(json.datos);
      // Se sacan las elegidas que ya no están disponibles en las fechas nuevas
      setElegidas((lista) =>
        lista.filter((e) => json.datos.some((h: HabitacionDisponible) => h.id === e.idHabitacion && h.disponible))
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConsultando(false);
    }
  }

  function alternar(h: HabitacionDisponible) {
    setElegidas((lista) =>
      lista.some((e) => e.idHabitacion === h.id)
        ? lista.filter((e) => e.idHabitacion !== h.id)
        : [...lista, { idHabitacion: h.id, cantPersonas: h.plazas, precioNoche: Number(h.precioBase) }]
    );
  }

  function actualizar(idHabitacion: number, cambios: Partial<Elegida>) {
    setElegidas((lista) => lista.map((e) => (e.idHabitacion === idHabitacion ? { ...e, ...cambios } : e)));
  }

  const cantNoches = fechaEntrada && fechaSalida && fechaSalida > fechaEntrada ? noches(fechaEntrada, fechaSalida) : 0;
  const total = redondear(elegidas.reduce((s, e) => s + Number(e.precioNoche) * cantNoches, 0));
  const sena = montoSena(total);

  function validar(): string | null {
    if (!cliente) return 'Elegí el cliente que hace la reserva.';
    if (!fechaEntrada || !fechaSalida) return 'Elegí las fechas de la reserva.';
    if (fechaSalida <= fechaEntrada) return 'La fecha de salida tiene que ser posterior a la fecha de entrada.';
    if (!canal) return 'Elegí el canal por el que llegó la reserva.';
    if (elegidas.length === 0) return 'Elegí al menos una habitación.';
    for (const e of elegidas) {
      const h = habitaciones.find((x) => x.id === e.idHabitacion);
      if (!h) continue;
      if (!Number.isInteger(e.cantPersonas) || e.cantPersonas <= 0) {
        return `Indicá cuántas personas van en ${nombreUnidad(h.tipo, h.numero)}.`;
      }
      // RN19: la cantidad de personas no puede superar las plazas
      if (e.cantPersonas > h.plazas) {
        return `${nombreUnidad(h.tipo, h.numero)} tiene ${h.plazas} plazas y se cargaron ${e.cantPersonas} personas.`;
      }
      if (!(e.precioNoche >= 0)) return `El precio por noche de ${nombreUnidad(h.tipo, h.numero)} no puede ser negativo.`;
    }
    return null;
  }

  async function confirmar() {
    const problema = validar();
    if (problema) {
      setError(problema);
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      const r = await fetch('/api/reservas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idCliente: cliente!.id,
          fechaEntrada,
          fechaSalida,
          canal,
          detalles: elegidas,
        }),
      });
      const json = await r.json();
      if (!r.ok) {
        setError(json.error ?? 'No se pudo registrar la reserva.');
        if (r.status === 409) await consultarDisponibilidad();
        return;
      }
      router.push(`/reservas/${json.datos.id}`);
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main className="pagina">
      <h1 className="titulo">Nueva reserva</h1>
      <p className="subtitulo">La reserva queda pendiente hasta que se pague la seña ({PORCENTAJE_SENA} % del total).</p>

      {error && <p className="aviso">{error}</p>}

      {/* 1. Cliente */}
      <section className="formulario">
        <h2>1. Cliente</h2>
        {cliente ? (
          <div className="tarjeta-huesped">
            <div>
              <b>
                {cliente.apellido}, {cliente.nombre}
              </b>
              {cliente.esAfiliado && <span className="chip">Afiliado</span>}
              <div>
                <small>
                  DNI: {cliente.dni} · Tel: {cliente.telefono ?? '-'} · Correo: {cliente.correo ?? '-'}
                </small>
              </div>
            </div>
            <button className="boton boton-secundario" onClick={() => setCliente(null)}>
              Cambiar
            </button>
          </div>
        ) : (
          <form onSubmit={buscarCliente} className="acciones" style={{ alignItems: 'flex-end' }}>
            <div className="campos" style={{ gridTemplateColumns: '1fr' }}>
              <label>
                DNI del cliente
                <input value={dniBuscado} maxLength={20} onChange={(e) => setDniBuscado(e.target.value)} placeholder="Ej: 30123456" />
              </label>
            </div>
            <button type="submit" className="boton">
              Buscar
            </button>
          </form>
        )}
      </section>

      {/* 2. Fechas y canal */}
      <section className="formulario">
        <h2>2. Fechas y canal</h2>
        <div className="campos">
          <label>
            Fecha de entrada
            <input
              type="date"
              min={hoy || undefined}
              onFocus={() => setHoy(fechaLocal(new Date()))}
              value={fechaEntrada}
              onChange={(e) => setFechaEntrada(e.target.value)}
            />
          </label>
          <label>
            Fecha de salida (a las 10:00)
            <input type="date" min={fechaEntrada || undefined} value={fechaSalida} onChange={(e) => setFechaSalida(e.target.value)} />
          </label>
          <label>
            Canal
            <select value={canal} onChange={(e) => setCanal(e.target.value as Canal)}>
              <option value="">Elegir…</option>
              {(Object.keys(CANALES) as Canal[]).map((c) => (
                <option key={c} value={c}>
                  {CANALES[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="acciones" style={{ marginTop: 14 }}>
          <button className="boton" onClick={consultarDisponibilidad} disabled={consultando}>
            {consultando ? 'Consultando…' : 'Ver habitaciones disponibles'}
          </button>
        </div>
      </section>

      {/* 3. Habitaciones */}
      {habitaciones.length > 0 && (
        <section className="formulario">
          <h2>3. Habitaciones</h2>
          <table className="tabla">
            <thead>
              <tr>
                <th></th>
                <th>Unidad</th>
                <th>Estado</th>
                <th>Ubicación</th>
                <th>Plazas</th>
                <th>Personas</th>
                <th>Precio por noche</th>
                <th>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {habitaciones.map((h) => {
                const e = elegidas.find((x) => x.idHabitacion === h.id);
                return (
                  <tr key={h.id} className={claseFila(h)}>
                    <td>
                      <input type="checkbox" disabled={!h.disponible} checked={Boolean(e)} onChange={() => alternar(h)} />
                    </td>
                    <td>{nombreUnidad(h.tipo, h.numero)}</td>
                    <td>
                      <span className="etiqueta">{h.disponible ? 'Disponible' : 'No disponible'}</span>
                      {!h.disponible && h.motivo && <div className="estado-detalle">{h.motivo}</div>}
                    </td>
                    <td>{h.ubicacion}</td>
                    <td>{h.plazas}</td>
                    <td>
                      {e && (
                        <input
                          type="number"
                          min={1}
                          max={h.plazas}
                          value={e.cantPersonas}
                          onChange={(ev) => actualizar(h.id, { cantPersonas: Number(ev.target.value) })}
                          style={{ width: 70 }}
                        />
                      )}
                    </td>
                    <td>
                      {e ? (
                        <input
                          type="number"
                          min={0}
                          value={e.precioNoche}
                          onChange={(ev) => actualizar(h.id, { precioNoche: Number(ev.target.value) })}
                          style={{ width: 110 }}
                        />
                      ) : (
                        pesos(h.precioBase)
                      )}
                    </td>
                    <td>{e ? pesos(e.precioNoche * cantNoches) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="resumen">
            <span>
              {cantNoches} {cantNoches === 1 ? 'noche' : 'noches'}
            </span>
            <span>
              Total: <b>{pesos(total)}</b>
            </span>
            <span>
              Seña ({PORCENTAJE_SENA} %): <b>{pesos(sena)}</b>
            </span>
          </div>
        </section>
      )}

      <button className="boton" onClick={confirmar} disabled={guardando} style={{ padding: '10px 20px', fontSize: 15 }}>
        {guardando ? 'Guardando…' : 'Registrar reserva'}
      </button>

      {/* La persona ya está alojada: se pregunta si quiere hacer otra reserva */}
      {preguntaAlojado?.alojamiento && (
        <div className="modal-fondo">
          <div className="modal">
            <h2>Esta persona ya está alojada</h2>
            <p>
              <b>{preguntaAlojado.alojamiento.nombre}</b> está alojada en{' '}
              <b>{preguntaAlojado.alojamiento.habitaciones}</b> hasta el{' '}
              <b>{fecha(preguntaAlojado.alojamiento.fechaSalida)}</b>.
            </p>
            <p>¿Desea hacer otra reserva para otras fechas?</p>
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="boton boton-secundario"
                onClick={() => {
                  setPreguntaAlojado(null);
                  setDniBuscado('');
                }}
              >
                No
              </button>
              <button type="button" className="boton" onClick={() => seguirConCliente(preguntaAlojado)}>
                Sí, hacer otra reserva
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cliente no registrado: ventana para cargarlo (RN09) */}
      {modalCliente && (
        <div className="modal-fondo">
          <form className="modal" onSubmit={registrarCliente}>
            <h2>{desdeHuesped ? 'Registrar como cliente' : 'Cliente no registrado'}</h2>
            <p>
              {desdeHuesped ? (
                <>
                  Esta persona ya se alojó en la hostería: sus datos se completaron con los que ya estaban
                  guardados. Revisalos, agregá el correo si lo tiene y confirmá para registrarla como cliente.
                </>
              ) : (
                <>
                  El DNI <b>{modalCliente.dni}</b> no está registrado. Por favor, completá sus datos.
                </>
              )}
            </p>
            <div className="campos">
              <label>
                DNI
                <input value={modalCliente.dni} maxLength={20} onChange={(e) => setModalCliente({ ...modalCliente, dni: e.target.value })} />
              </label>
              <label>
                Nombre
                <input autoFocus value={modalCliente.nombre} maxLength={100} onChange={(e) => setModalCliente({ ...modalCliente, nombre: e.target.value })} />
              </label>
              <label>
                Apellido
                <input value={modalCliente.apellido} maxLength={100} onChange={(e) => setModalCliente({ ...modalCliente, apellido: e.target.value })} />
              </label>
              <label>
                Teléfono (opcional)
                <input value={modalCliente.telefono} maxLength={30} onChange={(e) => setModalCliente({ ...modalCliente, telefono: e.target.value })} />
              </label>
              <label>
                Correo (opcional)
                <input type="email" value={modalCliente.correo} maxLength={254} onChange={(e) => setModalCliente({ ...modalCliente, correo: e.target.value })} />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={modalCliente.esAfiliado}
                  onChange={(e) => setModalCliente({ ...modalCliente, esAfiliado: e.target.checked })}
                />
                Es afiliado
              </label>
            </div>
            {errorModal && (
              <p className="aviso" style={{ marginTop: 14 }}>
                {errorModal}
              </p>
            )}
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="boton boton-secundario" onClick={() => setModalCliente(null)}>
                Cancelar
              </button>
              <button type="submit" className="boton">
                Registrar cliente
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
