'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import FormPago from '@/components/FormPago';
import TablaPagos, { Pago } from '@/components/TablaPagos';
import { fecha, fechaHora, pesos } from '@/lib/formato';
import '../habitaciones/habitaciones.css';

interface EstadiaFila {
  id: number;
  estado: 'EN_CURSO' | 'FINALIZADA';
  checkIn: string;
  checkOut: string | null;
  fechaSalidaPrevista: string;
  responsable: string;
  responsableDni: string;
  habitaciones: string | null;
  idsHabitacion: number[];
  huespedes: number;
  total: number;
  pagado: number;
}

interface EstadiaDetalle {
  id: number;
  pagos: Pago[];
  totales: { total: number; pagado: number; restante: number };
}

// Cobro de estadías sin reserva (RN12): sus pagos se registran contra la estadía, no llevan seña
// (todo es saldo) y su total es el precio base de cada habitación ocupada por la cantidad de noches.
// Los pagos de las estadías que vienen de una reserva se registran en la reserva.
export default function CobrosPage() {
  const [lista, setLista] = useState<EstadiaFila[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<EstadiaDetalle | null>(null);
  const [mostrarPago, setMostrarPago] = useState(false);

  const cargarLista = useCallback(async () => {
    try {
      const r = await fetch('/api/estadias?sinReserva=1', { cache: 'no-store' });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? 'No se pudieron cargar las estadías.');
      setLista(json.datos);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    fetch('/api/estadias?sinReserva=1', { cache: 'no-store' })
      .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
      .then(({ ok, json }) => {
        if (!ok) throw new Error(json.error ?? 'No se pudieron cargar las estadías.');
        setLista(json.datos);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function abrir(id: number) {
    setAviso(null);
    setMostrarPago(false);
    const r = await fetch(`/api/estadias/${id}`, { cache: 'no-store' });
    const json = await r.json();
    if (!r.ok) setAviso(json.error ?? 'No se pudo cargar la estadía.');
    else setAbierta(json.datos);
  }

  async function despuesDeCambio(mensaje: string) {
    setAviso(mensaje);
    setMostrarPago(false);
    await cargarLista();
    if (abierta) await abrir(abierta.id);
    setAviso(mensaje);
  }

  return (
    <main className="pagina">
      <h1 className="titulo">Cobros de estadías</h1>
      <p className="subtitulo">
        Estadías sin reserva: precio base de cada habitación por la cantidad de noches. Los pagos de una estadía que
        viene de una reserva se registran en la <Link href="/reservas">reserva</Link>.
      </p>

      {aviso && <p className="aviso">{aviso}</p>}
      {error && <p className="aviso">{error}</p>}

      {lista.length === 0 ? (
        <p>No hay estadías sin reserva.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>N°</th>
              <th>Responsable</th>
              <th>Habitaciones</th>
              <th>Check-in</th>
              <th>Salida</th>
              <th>Total</th>
              <th>Pagado</th>
              <th>Falta</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((e) => (
              <tr key={e.id} className={abierta?.id === e.id ? 'fila-elegida' : undefined}>
                <td>{e.id}</td>
                <td>
                  {e.responsable}
                  <div>
                    <small>
                      DNI {e.responsableDni} · {e.huespedes} {e.huespedes === 1 ? 'huésped' : 'huéspedes'}
                    </small>
                  </div>
                </td>
                <td>{e.habitaciones ?? '-'}</td>
                <td>{fechaHora(e.checkIn)}</td>
                <td>
                  {e.checkOut ? fechaHora(e.checkOut) : `Prevista ${fecha(e.fechaSalidaPrevista)}`}
                  <div className="estado-detalle">{e.estado === 'EN_CURSO' ? 'En curso' : 'Finalizada'}</div>
                </td>
                <td>{pesos(e.total)}</td>
                <td>{pesos(e.pagado)}</td>
                <td>{pesos(Math.max(e.total - e.pagado, 0))}</td>
                <td>
                  <div className="acciones">
                    <button className="boton boton-secundario" onClick={() => abrir(e.id)}>
                      Pagos
                    </button>
                    {/* Atajo al panel con solo su habitación, para registrar la salida (check-out) */}
                    {e.estado === 'EN_CURSO' && e.idsHabitacion?.length > 0 && (
                      <Link
                        className="boton boton-secundario"
                        href={`/habitaciones?ver=${e.idsHabitacion.join(',')}&de=${encodeURIComponent(e.responsable)}`}
                      >
                        Ir a la habitación
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {abierta && (
        <section className="formulario" style={{ marginTop: 18 }}>
          <h2>Pagos de la estadía N° {abierta.id}</h2>
          <div className="resumen">
            <span>
              Total: <b>{pesos(abierta.totales.total)}</b>
            </span>
            <span>
              Pagado: <b>{pesos(abierta.totales.pagado)}</b>
            </span>
            <span>
              Falta: <b>{pesos(abierta.totales.restante)}</b>
            </span>
          </div>

          {abierta.totales.restante > 0 && !mostrarPago && (
            <div className="acciones" style={{ margin: '12px 0' }}>
              <button className="boton" onClick={() => setMostrarPago(true)}>
                Registrar pago
              </button>
            </div>
          )}

          {mostrarPago && (
            <FormPago
              idEstadia={abierta.id}
              sena={null}
              restante={abierta.totales.restante}
              onRegistrado={despuesDeCambio}
              onCancelar={() => setMostrarPago(false)}
            />
          )}

          <TablaPagos pagos={abierta.pagos} editable onCambio={despuesDeCambio} />
        </section>
      )}
    </main>
  );
}
