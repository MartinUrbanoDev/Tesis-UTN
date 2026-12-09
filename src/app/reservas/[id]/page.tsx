'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import FormPago from '@/components/FormPago';
import TablaPagos, { Pago } from '@/components/TablaPagos';
import {
  calcularDevolucion,
  CANALES,
  Canal,
  esEfectivo,
  EstadoReserva,
  ETIQUETAS_RESERVA,
  ETIQUETAS_SITUACION_PAGO,
  DIAS_CANCELACION_SIN_CARGO,
  HORAS_VIGENCIA_PENDIENTE,
  PORCENTAJE_SENA,
  redondear,
  SituacionPago,
} from '@/reglas/reservas';
import { fecha, fechaHora, nombreUnidad, pesos } from '@/lib/formato';
import '../../habitaciones/habitaciones.css';

interface DetalleReserva {
  id: number;
  idHabitacion: number;
  tipo: string;
  numero: number;
  ubicacion: string;
  plazas: number;
  cantPersonas: number;
  precioNoche: number;
  estadoHabitacion: string;
}

interface Reserva {
  id: number;
  estado: EstadoReserva;
  canal: Canal;
  fechaEntrada: string;
  fechaSalida: string;
  noches: number;
  fechaCreacion: string;
  fechaCancelacion: string | null;
  motivoCancelacion: string | null;
  senaDevuelta: number;
  senaRetenida: number;
  diasParaEntrada: number;
  enFechaDeIngreso: boolean;
  vencida: boolean;
  idEstadia: number | null;
  idsHabitacionEstadia: number[];
  cliente: { id: number; dni: string; nombre: string; apellido: string; telefono: string | null; correo: string | null; esAfiliado: boolean };
  detalles: DetalleReserva[];
  pagos: Pago[];
  totales: {
    total: number;
    sena: number;
    senaPagada: number;
    senaSinConfirmar: number;
    saldoPagado: number;
    saldoSinConfirmar: number;
    devuelto: number;
    pagado: number;
    restante: number;
    situacion: SituacionPago;
  };
}

interface HabitacionDisponible {
  id: number;
  tipo: string;
  numero: number;
  plazas: number;
  disponible: boolean;
  motivo: string | null;
}

interface FormaPago {
  id: number;
  nombre: string;
}

// Detalle de una reserva: datos, habitaciones (y reubicación, RN21), pagos (RN12 y RN13),
// check-in (RN13 y RN22), no presentado (RN13) y cancelación (RN27).
export default function ReservaPage() {
  const { id } = useParams<{ id: string }>();
  const [reserva, setReserva] = useState<Reserva | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mostrarPago, setMostrarPago] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Reubicar una habitación (RN21)
  const [reubicando, setReubicando] = useState<DetalleReserva | null>(null);
  const [opciones, setOpciones] = useState<HabitacionDisponible[]>([]);
  const [nuevaHabitacion, setNuevaHabitacion] = useState<number | ''>('');

  // Cancelación (RN27)
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [formas, setFormas] = useState<FormaPago[]>([]);
  const [idFormaDevolucion, setIdFormaDevolucion] = useState<number | ''>('');
  const [nroDevolucion, setNroDevolucion] = useState('');
  const [errorCancelar, setErrorCancelar] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/reservas/${id}`, { cache: 'no-store' });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? 'No se pudo cargar la reserva.');
      setReserva(json.datos);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    fetch(`/api/reservas/${id}`, { cache: 'no-store' })
      .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
      .then(({ ok, json }) => {
        if (!ok) throw new Error(json.error ?? 'No se pudo cargar la reserva.');
        setReserva(json.datos);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  async function despuesDeCambio(mensaje: string) {
    setAviso(mensaje);
    setMostrarPago(false);
    await cargar();
  }

  // RN13: si no se presentan en la fecha de entrada, pasa a NO_PRESENTADO
  async function noPresentado() {
    if (!confirm('¿Marcar la reserva como "no presentado"? Los huéspedes no llegaron en la fecha de entrada.')) return;
    setEnviando(true);
    setAviso(null);
    try {
      const r = await fetch(`/api/reservas/${id}/no-presentado`, { method: 'POST' });
      const json = await r.json();
      if (!r.ok) setAviso(json.error ?? 'No se pudo actualizar la reserva.');
      else await despuesDeCambio(json.mensaje);
    } finally {
      setEnviando(false);
    }
  }

  async function abrirReubicar(d: DetalleReserva) {
    if (!reserva) return;
    setReubicando(d);
    setNuevaHabitacion('');
    const r = await fetch(
      `/api/disponibilidad?entrada=${reserva.fechaEntrada}&salida=${reserva.fechaSalida}&excluirReserva=${reserva.id}`,
      { cache: 'no-store' }
    );
    const json = await r.json();
    setOpciones(json.datos ?? []);
  }

  async function guardarReubicacion() {
    if (!reubicando || !nuevaHabitacion) return;
    setEnviando(true);
    try {
      const r = await fetch(`/api/reservas/${id}/detalles/${reubicando.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idHabitacion: nuevaHabitacion }),
      });
      const json = await r.json();
      if (!r.ok) setAviso(json.error ?? 'No se pudo cambiar la habitación.');
      else {
        setReubicando(null);
        await despuesDeCambio(json.mensaje);
      }
    } finally {
      setEnviando(false);
    }
  }

  async function abrirCancelar() {
    setCancelando(true);
    setErrorCancelar(null);
    setMotivo(reserva?.vencida ? `Venció el plazo de ${HORAS_VIGENCIA_PENDIENTE} horas sin pagar la seña.` : '');
    const r = await fetch('/api/formas-pago?activas=1', { cache: 'no-store' });
    const json = await r.json();
    setFormas(json.datos ?? []);
  }

  async function confirmarCancelacion(e: React.FormEvent) {
    e.preventDefault();
    if (!reserva) return;
    setErrorCancelar(null);
    if (!motivo.trim()) return setErrorCancelar('Escribí el motivo de la cancelación.');
    const { devuelto } = calcularDevolucion(reserva.totales.senaPagada, reserva.diasParaEntrada);
    // RN27: también se devuelve completo el saldo que ya se hubiera abonado
    if (devuelto + reserva.totales.saldoPagado > 0) {
      if (!idFormaDevolucion) return setErrorCancelar('Elegí la forma de pago de la devolución.');
      const forma = formas.find((f) => f.id === idFormaDevolucion);
      if (forma && !esEfectivo(forma.nombre) && !nroDevolucion.trim()) {
        return setErrorCancelar('Ingresá el número de comprobante de la devolución.');
      }
    }
    setEnviando(true);
    try {
      const r = await fetch(`/api/reservas/${id}/cancelar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivo, idFormaPago: idFormaDevolucion || null, nroComprobante: nroDevolucion }),
      });
      const json = await r.json();
      if (!r.ok) setErrorCancelar(json.error ?? 'No se pudo cancelar la reserva.');
      else {
        setCancelando(false);
        await despuesDeCambio(json.mensaje);
      }
    } finally {
      setEnviando(false);
    }
  }

  if (error) {
    return (
      <main className="pagina">
        <p className="aviso">{error}</p>
        <Link href="/reservas" className="boton boton-secundario">
          Volver a reservas
        </Link>
      </main>
    );
  }
  if (!reserva) return <main className="pagina"><p>Cargando reserva…</p></main>;

  const t = reserva.totales;
  const abierta = reserva.estado === 'PENDIENTE' || reserva.estado === 'CONFIRMADA';
  const puedePagar = !reserva.vencida && ['PENDIENTE', 'CONFIRMADA', 'CONCRETADA'].includes(reserva.estado) && t.restante > 0;
  const faltaSena = t.senaPagada === 0 && t.senaSinConfirmar === 0;
  const devolucion = calcularDevolucion(t.senaPagada, reserva.diasParaEntrada);
  const totalADevolver = redondear(devolucion.devuelto + t.saldoPagado);
  const formaDevolucion = formas.find((f) => f.id === idFormaDevolucion);

  return (
    <main className="pagina">
      <p>
        <Link href="/reservas">← Reservas</Link>
      </p>
      <h1 className="titulo">
        Reserva N° {reserva.id} <span className={`estado-reserva ${reserva.estado}`}>{ETIQUETAS_RESERVA[reserva.estado]}</span>
      </h1>
      <p className="subtitulo">
        {fecha(reserva.fechaEntrada)} → {fecha(reserva.fechaSalida)} · {reserva.noches} {reserva.noches === 1 ? 'noche' : 'noches'} ·{' '}
        {CANALES[reserva.canal]} · Registrada el {fechaHora(reserva.fechaCreacion)}
      </p>

      {aviso && <p className="aviso">{aviso}</p>}

      {reserva.vencida && (
        <p className="aviso">
          ⚠ Pasaron {HORAS_VIGENCIA_PENDIENTE} horas sin pagar la seña: la reserva venció y ya no bloquea las habitaciones.
          Pasala a cancelada.
        </p>
      )}
      {reserva.estado === 'PENDIENTE' && !reserva.vencida && (
        <p className="aviso">
          La reserva bloquea sus habitaciones durante {HORAS_VIGENCIA_PENDIENTE} horas desde que se registró. Para
          confirmarla hay que registrar la seña ({PORCENTAJE_SENA} %: {pesos(t.sena)}).
        </p>
      )}

      {/* Acciones */}
      <div className="acciones" style={{ marginBottom: 18, flexWrap: 'wrap' }}>
        {reserva.estado === 'CONFIRMADA' && reserva.enFechaDeIngreso && (
          <Link href={`/ingreso?reserva=${reserva.id}`} className="boton">
            Registrar check-in
          </Link>
        )}
        {puedePagar && !mostrarPago && (
          <button className="boton" onClick={() => setMostrarPago(true)}>
            Registrar pago
          </button>
        )}
        {reserva.estado === 'CONFIRMADA' && reserva.diasParaEntrada <= 0 && (
          <button className="boton boton-secundario" disabled={enviando} onClick={noPresentado}>
            No se presentó
          </button>
        )}
        {abierta && (
          <button className="boton boton-peligro" disabled={enviando} onClick={abrirCancelar}>
            Cancelar reserva
          </button>
        )}
        {reserva.idEstadia && <span className="chip">Check-in hecho (estadía N° {reserva.idEstadia})</span>}
        {/* Atajo al panel con solo sus habitaciones, para registrar la salida (check-out) */}
        {reserva.idsHabitacionEstadia?.length > 0 && (
          <Link
            className="boton boton-secundario"
            href={`/habitaciones?ver=${reserva.idsHabitacionEstadia.join(',')}&de=${encodeURIComponent(
              `${reserva.cliente.nombre} ${reserva.cliente.apellido}`
            )}`}
          >
            Ir a la habitación
          </Link>
        )}
      </div>

      {/* Cliente */}
      <section className="formulario">
        <h2>Cliente</h2>
        <p>
          <Link href={`/clientes?dni=${encodeURIComponent(reserva.cliente.dni)}`}>
            <b>
              {reserva.cliente.apellido}, {reserva.cliente.nombre}
            </b>
          </Link>
          {reserva.cliente.esAfiliado && <span className="chip">Afiliado</span>}
        </p>
        <p>
          <small>
            DNI: {reserva.cliente.dni} · Tel: {reserva.cliente.telefono ?? '-'} · Correo: {reserva.cliente.correo ?? '-'}
          </small>{' '}
          <Link href={`/clientes?dni=${encodeURIComponent(reserva.cliente.dni)}`}>
            <small>Ver o editar datos</small>
          </Link>
        </p>
      </section>

      {/* Habitaciones */}
      <section className="formulario">
        <h2>Habitaciones</h2>
        <table className="tabla">
          <thead>
            <tr>
              <th>Unidad</th>
              <th>Ubicación</th>
              <th>Personas</th>
              <th>Precio por noche</th>
              <th>Subtotal</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {reserva.detalles.map((d) => (
              <tr key={d.id}>
                <td>
                  {nombreUnidad(d.tipo, d.numero)}
                  {d.estadoHabitacion === 'CLAUSURADA' && abierta && (
                    <div className="estado-detalle">Clausurada: hay que reubicarla</div>
                  )}
                </td>
                <td>{d.ubicacion}</td>
                <td>
                  {d.cantPersonas} de {d.plazas}
                </td>
                <td>{pesos(d.precioNoche)}</td>
                <td>{pesos(d.precioNoche * reserva.noches)}</td>
                <td>
                  {abierta && (
                    <button className="boton boton-secundario" onClick={() => abrirReubicar(d)}>
                      Cambiar habitación
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {reubicando && (
          <div className="tarjeta-huesped" style={{ marginTop: 14 }}>
            <div>
              <b>Cambiar {nombreUnidad(reubicando.tipo, reubicando.numero)}</b>
              <div>
                <select value={nuevaHabitacion} onChange={(e) => setNuevaHabitacion(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Elegir habitación disponible…</option>
                  {opciones
                    .filter((o) => o.id !== reubicando.idHabitacion)
                    .map((o) => (
                      <option key={o.id} value={o.id} disabled={!o.disponible || o.plazas < reubicando.cantPersonas}>
                        {nombreUnidad(o.tipo, o.numero)} · {o.plazas} plazas
                        {!o.disponible ? ` — ${o.motivo}` : o.plazas < reubicando.cantPersonas ? ' — sin plazas suficientes' : ''}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="acciones">
              <button className="boton" disabled={!nuevaHabitacion || enviando} onClick={guardarReubicacion}>
                Guardar
              </button>
              <button className="boton boton-secundario" onClick={() => setReubicando(null)}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        <div className="resumen">
          <span>
            Total: <b>{pesos(t.total)}</b>
          </span>
          <span>
            Seña ({PORCENTAJE_SENA} %): <b>{pesos(t.sena)}</b>
            {t.senaSinConfirmar > 0 ? ' · sin confirmar' : t.senaPagada > 0 ? ' · pagada' : ' · sin pagar'}
          </span>
          <span>
            Pagado: <b>{pesos(t.pagado)}</b>
            {t.saldoSinConfirmar > 0 && ' (hay un pago sin confirmar)'}
          </span>
          <span>
            Situación: <b className={`situacion-pago ${t.situacion}`}>{ETIQUETAS_SITUACION_PAGO[t.situacion]}</b>
          </span>
          <span>
            Falta: <b>{pesos(t.restante)}</b>
          </span>
        </div>
      </section>

      {/* Pagos */}
      {mostrarPago && (
        <FormPago
          idReserva={reserva.id}
          sena={faltaSena ? t.sena : null}
          restante={t.restante}
          onRegistrado={despuesDeCambio}
          onCancelar={() => setMostrarPago(false)}
        />
      )}

      <section className="formulario">
        <h2>Pagos</h2>
        <TablaPagos pagos={reserva.pagos} editable={reserva.estado !== 'CANCELADA' && reserva.estado !== 'NO_PRESENTADO'} onCambio={despuesDeCambio} />
      </section>

      {/* Datos de la cancelación (RN27) */}
      {reserva.estado === 'CANCELADA' && (
        <section className="formulario">
          <h2>Cancelación</h2>
          <p>
            <b>Fecha:</b> {fechaHora(reserva.fechaCancelacion)}
          </p>
          <p>
            <b>Motivo:</b> {reserva.motivoCancelacion}
          </p>
          <p>
            <b>Seña devuelta:</b> {pesos(reserva.senaDevuelta)} · <b>Seña retenida:</b> {pesos(reserva.senaRetenida)}
          </p>
        </section>
      )}

      {/* Ventana de cancelación (RN27) */}
      {cancelando && (
        <div className="modal-fondo">
          <form className="modal" onSubmit={confirmarCancelacion}>
            <h2>Cancelar reserva N° {reserva.id}</h2>
            <p>
              Faltan {Math.max(reserva.diasParaEntrada, 0)} días para la entrada. Seña pagada: <b>{pesos(t.senaPagada)}</b>.
            </p>
            {t.senaPagada > 0 && (
              <p>
                {reserva.diasParaEntrada >= DIAS_CANCELACION_SIN_CARGO
                  ? `Se cancela con ${DIAS_CANCELACION_SIN_CARGO} días o más de anticipación: se devuelve toda la seña.`
                  : `Se cancela con menos de ${DIAS_CANCELACION_SIN_CARGO} días de anticipación: la hostería retiene la seña.`}{' '}
                Seña devuelta: <b>{pesos(devolucion.devuelto)}</b> · seña retenida: <b>{pesos(devolucion.retenido)}</b>.
              </p>
            )}
            {t.saldoPagado > 0 && (
              <p>
                Saldo ya abonado: <b>{pesos(t.saldoPagado)}</b>. Se devuelve completo, porque el alojamiento no se prestó.
              </p>
            )}
            {totalADevolver > 0 && (
              <p>
                Total a devolver: <b>{pesos(totalADevolver)}</b>
              </p>
            )}
            <div className="campos" style={{ gridTemplateColumns: '1fr' }}>
              <label>
                Motivo
                <input value={motivo} maxLength={255} onChange={(e) => setMotivo(e.target.value)} autoFocus />
              </label>
              {totalADevolver > 0 && (
                <>
                  <label>
                    Forma de pago de la devolución
                    <select value={idFormaDevolucion} onChange={(e) => setIdFormaDevolucion(e.target.value ? Number(e.target.value) : '')}>
                      <option value="">Elegir…</option>
                      {formas.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nombre}
                        </option>
                      ))}
                    </select>
                  </label>
                  {formaDevolucion && !esEfectivo(formaDevolucion.nombre) && (
                    <label>
                      N° de operación / cupón
                      <input value={nroDevolucion} maxLength={50} onChange={(e) => setNroDevolucion(e.target.value)} />
                    </label>
                  )}
                </>
              )}
            </div>
            <p className="estado-detalle" style={{ marginTop: 10 }}>
              Una cancelación registrada no se puede borrar.
            </p>
            {errorCancelar && <p className="aviso" style={{ marginTop: 10 }}>{errorCancelar}</p>}
            <div className="acciones" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="boton boton-secundario" onClick={() => setCancelando(false)}>
                Volver
              </button>
              <button type="submit" className="boton boton-peligro" disabled={enviando}>
                Cancelar reserva
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
