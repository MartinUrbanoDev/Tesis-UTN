'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Habitacion, EstadoHabitacion } from '@/data/habitaciones';
import '../habitaciones/habitaciones.css';

// HUESPED según el DER: dni VARCHAR(20), nombre y apellido VARCHAR(100), telefono VARCHAR(30) NULL.
// id = null → huésped nuevo, todavía no guardado: se guarda junto con la estadía al confirmar,
// porque un huésped existe porque se alojó al menos una vez (DER, relación "Figura en").
interface HuespedLista {
  id: number | null;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
}

// Cada huésped de la estadía con la habitación que se le asigna (DETALLE_ESTADIA, RN16 y RN22)
interface Asignacion {
  huesped: HuespedLista;
  idHabitacion: number | null;
}

// Por qué una habitación no se puede asignar (RN05 y RN21)
const NO_DISPONIBLE: Record<Exclude<EstadoHabitacion, 'LIBRE'>, string> = {
  OCUPADA: 'Ocupada',
  EN_LIMPIEZA: 'No disponible – en limpieza',
  CLAUSURADA: 'Clausurada',
};

// Fecha en formato AAAA-MM-DD (hora local)
function fechaLocal(fecha: Date): string {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${anio}-${mes}-${dia}`;
}

// Plazas: simple = 1, matrimonial = 2, cucheta = 2 (RN01)
function plazas(h: Habitacion): number {
  return h.camasSimples + h.camasMatrimoniales * 2 + h.cuchetas * 2;
}

function nombreHabitacion(h: Habitacion): string {
  return h.tipo === 'DEPARTAMENTO' ? `Depto ${h.numero}` : `Habitación ${h.numero}`;
}

// DNI como texto, sin puntos ni espacios (DER: VARCHAR(20))
function limpiarDni(dni: string): string {
  return dni.replace(/[.\s]/g, '').toUpperCase();
}

export default function IngresoPage() {
  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [asignaciones, setAsignaciones] = useState<Asignacion[]>([]);
  const [dniResponsable, setDniResponsable] = useState<string | null>(null);
  const [fechaSalida, setFechaSalida] = useState('');
  // Habitación elegida desde el panel (/ingreso?habitacion=...)
  const [habitacionElegida, setHabitacionElegida] = useState<number | null>(null);
  // Check-in de una reserva (/ingreso?reserva=...): se usan sus habitaciones y su fecha de salida (RN13, RN22, RN26)
  const [reserva, setReserva] = useState<{ id: number; cliente: string; fechaSalida: string; habitaciones: number[] } | null>(null);
  // Fecha mínima del calendario (mañana). Se calcula al tocar el campo, no al dibujar la página.
  const [minFecha, setMinFecha] = useState('');
  // Fecha de ingreso: siempre es hoy (el check-in se registra en el momento en que llega la persona).
  // Se calcula en el navegador al abrir la pantalla; la fecha y hora exactas las guarda el back al confirmar.
  const [fechaIngreso, setFechaIngreso] = useState('');

  // Búsqueda por DNI
  const [dniBuscado, setDniBuscado] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [encontrado, setEncontrado] = useState<HuespedLista | null>(null);

  // Ventana emergente para un DNI no registrado
  const [modal, setModal] = useState<{ dni: string; nombre: string; apellido: string; telefono: string } | null>(null);
  // Los datos de la ventana se completaron con los que ya tenía como cliente (de una reserva)
  const [desdeCliente, setDesdeCliente] = useState(false);
  // La persona ya está alojada en otra estadía en curso: se avisa y se ofrece hacer una reserva
  const [yaAlojado, setYaAlojado] = useState<{ dni: string; nombre: string; habitaciones: string; fechaSalida: string } | null>(null);
  const [errorModal, setErrorModal] = useState<string | null>(null);

  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Trae las habitaciones; las que no están LIBRES se muestran deshabilitadas con el motivo.
  // Si se llegó desde Huéspedes (?dni=...) o desde el panel (?habitacion=...), viene ya cargado.
  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);
    const dniInicial = parametros.get('dni');
    const habitacionInicial = Number(parametros.get('habitacion'));
    const reservaInicial = Number(parametros.get('reserva'));
    const tomarFechaDeHoy = setTimeout(() => setFechaIngreso(fechaLocal(new Date())), 0);

    fetch('/api/habitaciones', { cache: 'no-store' })
      .then((respuesta) => respuesta.json())
      .then((json) => {
        setHabitaciones(json.datos ?? []);
        if (dniInicial) setDniBuscado(dniInicial);
        if (Number.isInteger(habitacionInicial) && habitacionInicial > 0) setHabitacionElegida(habitacionInicial);
      })
      .catch(() => setError('No se pudieron cargar las habitaciones.'));

    if (Number.isInteger(reservaInicial) && reservaInicial > 0) {
      fetch(`/api/reservas/${reservaInicial}`, { cache: 'no-store' })
        .then((respuesta) => respuesta.json().then((json) => ({ ok: respuesta.ok, json })))
        .then(({ ok, json }) => {
          if (!ok) throw new Error(json.error ?? 'No se pudo cargar la reserva.');
          const r = json.datos;
          setReserva({
            id: r.id,
            cliente: `${r.cliente.nombre} ${r.cliente.apellido}`,
            fechaSalida: r.fechaSalida,
            habitaciones: r.detalles.map((d: { idHabitacion: number }) => d.idHabitacion),
          });
          setFechaSalida(r.fechaSalida);
          if (r.detalles.length === 1) setHabitacionElegida(r.detalles[0].idHabitacion);
        })
        .catch((e) => setError(e.message));
    }

    return () => clearTimeout(tomarFechaDeHoy);
  }, []);

  async function recargarHabitaciones() {
    const respuesta = await fetch('/api/habitaciones', { cache: 'no-store' });
    const json = await respuesta.json();
    setHabitaciones(json.datos ?? []);
  }

  const libres = habitaciones.filter((h) => h.estado === 'LIBRE');

  // Agrega un huésped a la lista. El primero queda como responsable (RN14).
  // Si se llegó desde el panel, se le asigna esa habitación.
  function agregar(h: HuespedLista) {
    if (asignaciones.some((a) => a.huesped.dni === h.dni)) {
      setError('Ese huésped ya está en la lista.');
      return;
    }
    setAsignaciones((lista) => [...lista, { huesped: h, idHabitacion: habitacionElegida }]);
    if (dniResponsable === null) setDniResponsable(h.dni);
    setDniBuscado('');
    setEncontrado(null);
    setModal(null);
    setError(null);
  }

  // Busca el DNI en la base (RN17: los datos de cada huésped se guardan una sola vez)
  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    setEncontrado(null);

    const dni = limpiarDni(dniBuscado);
    if (!dni) {
      setError('Ingresá un DNI.');
      return;
    }

    setBuscando(true);
    try {
      // Se busca como huésped y, a la vez, como cliente (para saber si está alojado ahora
      // y para no volver a cargar los datos de alguien que ya reservó)
      const [respuesta, respuestaCliente] = await Promise.all([
        fetch(`/api/huespedes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' }),
        fetch(`/api/clientes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' }),
      ]);
      const json = await respuesta.json();
      const jsonCliente = await respuestaCliente.json().catch(() => ({}));

      // Ya está alojado en una estadía en curso: no puede estar en dos habitaciones a la vez
      if (jsonCliente?.alojamiento) {
        setYaAlojado({ dni, ...jsonCliente.alojamiento });
        return;
      }

      if (respuesta.ok) {
        // Registrado: se muestran sus datos guardados
        setEncontrado(json.datos);
      } else if (respuesta.status === 404) {
        // No registrado como huésped: se abre la ventana para completar sus datos.
        // Si ya es cliente (reservó alguna vez), se completa con esos datos.
        const c = respuestaCliente.ok ? jsonCliente.datos : null;
        setErrorModal(null);
        setDesdeCliente(Boolean(c));
        setModal({ dni, nombre: c?.nombre ?? '', apellido: c?.apellido ?? '', telefono: c?.telefono ?? '' });
      } else {
        setError(json.error ?? 'No se pudo buscar el huésped.');
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setBuscando(false);
    }
  }

  // Agrega el huésped nuevo a la lista SIN guardarlo todavía:
  // se guarda junto con la estadía al confirmar el ingreso.
  function agregarNuevo(e: React.FormEvent) {
    e.preventDefault();
    if (!modal) return;
    setErrorModal(null);

    const dni = limpiarDni(modal.dni);
    if (!dni || !modal.nombre.trim() || !modal.apellido.trim()) {
      setErrorModal('DNI, nombre y apellido son obligatorios.');
      return;
    }

    agregar({
      id: null,
      dni,
      nombre: modal.nombre.trim(),
      apellido: modal.apellido.trim(),
      telefono: modal.telefono.trim() || null,
    });
  }

  function quitar(dni: string) {
    setAsignaciones((lista) => lista.filter((a) => a.huesped.dni !== dni));
    if (dniResponsable === dni) setDniResponsable(null);
  }

  function asignarHabitacion(dni: string, idHabitacion: number | null) {
    setAsignaciones((lista) => lista.map((a) => (a.huesped.dni === dni ? { ...a, idHabitacion } : a)));
  }

  // Cuántos huéspedes van en cada habitación (RN19)
  const ocupacion = new Map<number, number>();
  asignaciones.forEach((a) => {
    if (a.idHabitacion !== null) ocupacion.set(a.idHabitacion, (ocupacion.get(a.idHabitacion) ?? 0) + 1);
  });
  const habitacionesUsadas = habitaciones.filter((h) => ocupacion.has(h.id));
  const excedidas = habitacionesUsadas.filter((h) => (ocupacion.get(h.id) ?? 0) > plazas(h));

  // Controles antes de confirmar, según las reglas de negocio
  function validar(): string | null {
    if (asignaciones.length === 0) return 'Agregá al menos un huésped.';
    if (dniResponsable === null || !asignaciones.some((a) => a.huesped.dni === dniResponsable)) {
      return 'Elegí el huésped responsable de la estadía; tiene que figurar entre sus huéspedes.';
    }
    const hoy = fechaLocal(new Date());
    if (!fechaSalida) return 'La fecha de salida prevista es obligatoria.';
    if (fechaSalida <= hoy) return 'La fecha de salida prevista tiene que ser posterior al check-in.';
    if (asignaciones.some((a) => a.idHabitacion === null)) return 'Asigná una habitación a cada huésped.';

    // Una habitación que no está LIBRE no se puede ocupar ni asignar (RN05 y RN21)
    for (const h of habitacionesUsadas) {
      if (h.estado !== 'LIBRE') {
        return `${nombreHabitacion(h)} todavía no está disponible: ${NO_DISPONIBLE[h.estado].toLowerCase()}.`;
      }
    }

    if (excedidas.length > 0) {
      const h = excedidas[0];
      return `${nombreHabitacion(h)} tiene ${ocupacion.get(h.id)} huéspedes y solo ${plazas(h)} plazas.`;
    }
    return null;
  }

  // Manda todo junto: huéspedes nuevos, ESTADIA (EN_CURSO, check-in = ahora) y un DETALLE_ESTADIA por huésped.
  // El back lo guarda en una sola operación y pasa las habitaciones a OCUPADA (RN04 y RN08).
  async function confirmar() {
    setAviso(null);
    const problema = validar();
    if (problema) {
      setError(problema);
      return;
    }
    setError(null);
    setGuardando(true);

    try {
      const respuesta = await fetch('/api/ingreso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idReserva: reserva?.id ?? null,
          dniResponsable,
          fechaSalidaPrevista: fechaSalida,
          huespedes: asignaciones.map((a) => ({
            idHuesped: a.huesped.id, // null = nuevo
            dni: a.huesped.dni,
            nombre: a.huesped.nombre,
            apellido: a.huesped.apellido,
            telefono: a.huesped.telefono,
            idHabitacion: a.idHabitacion,
          })),
        }),
      });
      const json = await respuesta.json();

      if (!respuesta.ok) {
        setError(json.error ?? 'No se pudo registrar el ingreso.');
        await recargarHabitaciones();
        return;
      }

      setAviso(json.mensaje ?? 'Ingreso registrado. Las habitaciones quedaron ocupadas.');
      setReserva(null);
      setAsignaciones([]);
      setDniResponsable(null);
      setFechaSalida('');
      setHabitacionElegida(null);
      await recargarHabitaciones();
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main className="pagina">
      <h1 className="titulo">Registrar ingreso</h1>
      <p className="subtitulo">
        {reserva ? `Check-in de la reserva N° ${reserva.id} · ${reserva.cliente}` : 'Check-in'}
      </p>
      {reserva && (
        <p className="aviso">
          Se usan las habitaciones de la reserva y su fecha de salida. <Link href={`/reservas/${reserva.id}`}>Ver la reserva</Link>
        </p>
      )}

      {aviso && <p className="aviso">{aviso}</p>}
      {error && <p className="aviso">{error}</p>}

      {/* 1. Huéspedes */}
      <section className="formulario">
        <h2>1. Huéspedes</h2>

        <form onSubmit={buscar} className="acciones" style={{ alignItems: 'flex-end', marginBottom: 14 }}>
          <div className="campos" style={{ gridTemplateColumns: '1fr' }}>
            <label>
              DNI
              <input
                value={dniBuscado}
                maxLength={20}
                onChange={(e) => setDniBuscado(e.target.value)}
                placeholder="Ej: 30123456"
              />
            </label>
          </div>
          <button type="submit" className="boton" disabled={buscando}>
            {buscando ? 'Buscando…' : 'Buscar'}
          </button>
        </form>

        {/* Caso 1: el DNI está registrado → se muestran sus datos */}
        {encontrado && (
          <div className="tarjeta-huesped">
            <div>
              <b>✔ Huésped registrado</b>
              <div>
                {encontrado.apellido}, {encontrado.nombre}
              </div>
              <small>
                DNI: {encontrado.dni} · Tel: {encontrado.telefono ?? '-'}
              </small>
            </div>
            <button className="boton" onClick={() => agregar(encontrado)}>
              Agregar a la estadía
            </button>
          </div>
        )}

        {asignaciones.length === 0 ? (
          <p>Todavía no agregaste huéspedes.</p>
        ) : (
          <table className="tabla">
            <thead>
              <tr>
                <th>Responsable</th>
                <th>DNI</th>
                <th>Nombre</th>
                <th>Habitación</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {asignaciones.map((a) => (
                <tr key={a.huesped.dni}>
                  <td>
                    <input
                      type="radio"
                      name="responsable"
                      checked={dniResponsable === a.huesped.dni}
                      onChange={() => setDniResponsable(a.huesped.dni)}
                    />
                  </td>
                  <td>{a.huesped.dni}</td>
                  <td>
                    {a.huesped.apellido}, {a.huesped.nombre}
                    {a.huesped.id === null && <small> (nuevo)</small>}
                  </td>
                  <td>
                    <select
                      value={a.idHabitacion ?? ''}
                      onChange={(e) => asignarHabitacion(a.huesped.dni, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">Elegir…</option>
                      {habitaciones.filter((h) => !reserva || reserva.habitaciones.includes(h.id)).map((h) => (
                        <option key={h.id} value={h.id} disabled={h.estado !== 'LIBRE'}>
                          {nombreHabitacion(h)} · {h.ubicacion} · {plazas(h)} plazas
                          {h.estado !== 'LIBRE' ? ` — ${NO_DISPONIBLE[h.estado]}` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button className="boton boton-secundario" onClick={() => quitar(a.huesped.dni)}>
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {habitaciones.length > 0 && libres.length === 0 && (
          <p className="aviso">No hay habitaciones libres en este momento.</p>
        )}
      </section>

      {/* 2. Fechas: el ingreso es hoy y no se puede cambiar; la salida la elige el encargado */}
      <section className="formulario">
        <h2>2. Fechas</h2>
        <div className="campos">
          <label>
            Fecha de ingreso (hoy)
            <input type="date" value={fechaIngreso} disabled readOnly />
          </label>
          <label>
            Fecha de salida prevista (la salida es a las 10:00)
            <input
              type="date"
              min={minFecha || undefined}
              onFocus={() => setMinFecha(fechaLocal(new Date(Date.now() + 24 * 60 * 60 * 1000)))}
              value={fechaSalida}
              disabled={reserva !== null}
              onChange={(e) => setFechaSalida(e.target.value)}
            />
          </label>
        </div>
      </section>

      {/* 3. Capacidad por habitación */}
      {habitacionesUsadas.length > 0 && (
        <section className="formulario">
          <h2>3. Capacidad</h2>
          {habitacionesUsadas.map((h) => {
            const cantidad = ocupacion.get(h.id) ?? 0;
            const pasada = cantidad > plazas(h);
            return (
              <p key={h.id} style={{ color: pasada ? '#d24646' : '#2f4f3e', fontWeight: pasada ? 700 : 400 }}>
                {nombreHabitacion(h)}: {cantidad} de {plazas(h)} plazas {pasada && '— supera la capacidad'}
              </p>
            );
          })}
        </section>
      )}

      <button className="boton" onClick={confirmar} disabled={guardando} style={{ padding: '10px 20px', fontSize: 15 }}>
        {guardando ? 'Registrando…' : 'Confirmar ingreso'}
      </button>

      {/* La persona ya está alojada: no puede estar en dos estadías a la vez. Se ofrece hacer una reserva. */}
      {yaAlojado && (
        <div className="modal-fondo">
          <div className="modal">
            <h2>Esta persona ya está alojada</h2>
            <p>
              <b>{yaAlojado.nombre}</b> está alojada en <b>{yaAlojado.habitaciones}</b> hasta el{' '}
              <b>{yaAlojado.fechaSalida.split('-').reverse().join('/')}</b>, así que no se puede registrar otro ingreso.
            </p>
            <p>¿Desea hacer una reserva para otras fechas?</p>
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="boton boton-secundario"
                onClick={() => {
                  setYaAlojado(null);
                  setDniBuscado('');
                }}
              >
                No
              </button>
              <Link className="boton" href={`/reservas/nueva?cliente=${encodeURIComponent(yaAlojado.dni)}`}>
                Sí, hacer una reserva
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Caso 2: el DNI no está registrado → ventana emergente para completar sus datos */}
      {modal && (
        <div className="modal-fondo">
          <form className="modal" onSubmit={agregarNuevo}>
            <h2>Huésped no registrado</h2>
            <p>
              {desdeCliente ? (
                <>Esta persona ya hizo una reserva: sus datos se completaron con los que ya estaban guardados. Revisalos y agregala.</>
              ) : (
                <>
                  El DNI <b>{modal.dni}</b> no está registrado. Por favor, completá sus datos.
                </>
              )}
            </p>

            <div className="campos">
              <label>
                DNI
                <input value={modal.dni} maxLength={20} onChange={(e) => setModal({ ...modal, dni: e.target.value })} />
              </label>
              <label>
                Nombre
                <input
                  value={modal.nombre}
                  maxLength={100}
                  autoFocus
                  onChange={(e) => setModal({ ...modal, nombre: e.target.value })}
                />
              </label>
              <label>
                Apellido
                <input
                  value={modal.apellido}
                  maxLength={100}
                  onChange={(e) => setModal({ ...modal, apellido: e.target.value })}
                />
              </label>
              <label>
                Teléfono (opcional)
                <input
                  value={modal.telefono}
                  maxLength={30}
                  onChange={(e) => setModal({ ...modal, telefono: e.target.value })}
                />
              </label>
            </div>

            {errorModal && (
              <p className="aviso" style={{ marginTop: 14 }}>
                {errorModal}
              </p>
            )}

            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="boton boton-secundario" onClick={() => setModal(null)}>
                Cancelar
              </button>
              <button type="submit" className="boton">
                Agregar a la estadía
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}