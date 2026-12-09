'use client';

import { useState } from 'react';
import { EstadoPago, ETIQUETAS_PAGO } from '@/reglas/reservas';
import { fechaHora, pesos } from '@/lib/formato';

export interface Pago {
  id: number;
  fecha: string;
  estado: EstadoPago;
  observacion: string | null;
  monto: number;
  detalles: { concepto: string; monto: number; formaPago: string; nroComprobante: string | null }[];
}

const CONCEPTOS: Record<string, string> = { 'SEÑA': 'Seña', SALDO: 'Saldo', DEVOLUCION: 'Devolución' };

// Pagos de una reserva o de una estadía (RN12): confirmar un pago pendiente o anularlo.
// Un pago anulado no se borra, pero no se cuenta en los totales.
export default function TablaPagos({
  pagos,
  editable,
  onCambio,
}: {
  pagos: Pago[];
  editable: boolean;
  onCambio: (mensaje: string) => void;
}) {
  const [enviando, setEnviando] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function accion(pago: Pago, tipo: 'confirmar' | 'anular') {
    if (tipo === 'anular' && !confirm('¿Anular este pago? No se borra, pero deja de contarse en los totales.')) return;
    setEnviando(pago.id);
    setError(null);
    try {
      const r = await fetch(`/api/pagos/${pago.id}/${tipo}`, { method: 'POST' });
      const json = await r.json();
      if (!r.ok) setError(json.error ?? 'No se pudo actualizar el pago.');
      else onCambio(json.mensaje ?? 'Pago actualizado.');
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setEnviando(null);
    }
  }

  if (pagos.length === 0) return <p>Todavía no hay pagos registrados.</p>;

  return (
    <>
      {error && <p className="aviso">{error}</p>}
      <table className="tabla">
        <thead>
          <tr>
            <th>N°</th>
            <th>Fecha</th>
            <th>Detalle</th>
            <th>Monto</th>
            <th>Estado</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {pagos.map((p) => {
            const esDevolucion = p.detalles.some((d) => d.concepto === 'DEVOLUCION');
            return (
              <tr key={p.id} className={p.estado === 'ANULADO' ? 'fila-anulada' : undefined}>
                <td>{p.id}</td>
                <td>{fechaHora(p.fecha)}</td>
                <td>
                  {p.detalles.map((d, i) => (
                    <div key={i}>
                      {CONCEPTOS[d.concepto] ?? d.concepto} · {d.formaPago} · {pesos(d.monto)}
                      {d.nroComprobante && <small> · N° {d.nroComprobante}</small>}
                    </div>
                  ))}
                  {p.observacion && <small>{p.observacion}</small>}
                </td>
                <td>{esDevolucion ? `− ${pesos(p.monto)}` : pesos(p.monto)}</td>
                <td>
                  <span className={`estado-pago ${p.estado}`}>{ETIQUETAS_PAGO[p.estado]}</span>
                </td>
                <td>
                  {editable && p.estado === 'PENDIENTE' && (
                    <button className="boton" disabled={enviando === p.id} onClick={() => accion(p, 'confirmar')}>
                      Confirmar
                    </button>
                  )}
                  {editable && p.estado !== 'ANULADO' && !esDevolucion && (
                    <button className="boton boton-secundario" disabled={enviando === p.id} onClick={() => accion(p, 'anular')}>
                      Anular
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
