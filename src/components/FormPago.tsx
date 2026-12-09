'use client';

import { useEffect, useState } from 'react';
import { ConceptoPago, esEfectivo, redondear } from '@/reglas/reservas';
import { pesos } from '@/lib/formato';

interface FormaPago {
  id: number;
  nombre: string;
}

interface Linea {
  concepto: ConceptoPago;
  idFormaPago: number | '';
  monto: number | '';
  nroComprobante: string;
}

// Registrar un pago (RN12 y RN13). Un pago puede combinar varias formas de pago (una línea por cada una).
// En transferencias y tarjetas se pide el número de operación o de cupón; en efectivo queda vacío.
export default function FormPago({
  idReserva,
  idEstadia,
  sena,
  restante,
  onRegistrado,
  onCancelar,
}: {
  idReserva?: number;
  idEstadia?: number;
  sena: number | null; // monto de la seña si todavía falta pagarla; null si ya está o no corresponde
  restante: number;
  onRegistrado: (mensaje: string) => void;
  onCancelar: () => void;
}) {
  const conceptoInicial: ConceptoPago = sena !== null ? 'SEÑA' : 'SALDO';
  const [formas, setFormas] = useState<FormaPago[]>([]);
  const [lineas, setLineas] = useState<Linea[]>([
    { concepto: conceptoInicial, idFormaPago: '', monto: sena ?? '', nroComprobante: '' },
  ]);
  const [observacion, setObservacion] = useState('');
  const [confirmado, setConfirmado] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Solo formas de pago activas (RN12)
  useEffect(() => {
    fetch('/api/formas-pago?activas=1', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => setFormas(json.datos ?? []))
      .catch(() => setError('No se pudieron cargar las formas de pago.'));
  }, []);

  // RN13: la seña es un monto fijo (30 % del total). Si una línea es SEÑA, su monto se pone solo
  // y no se puede escribir, así no hay errores de tipeo. Solo puede haber una línea de seña.
  function cambiar(i: number, cambios: Partial<Linea>) {
    setLineas((l) =>
      l.map((linea, j) => {
        if (j !== i) return linea;
        const nueva = { ...linea, ...cambios };
        if (cambios.concepto === 'SEÑA' && sena !== null) nueva.monto = sena;
        if (cambios.concepto === 'SALDO' && linea.concepto === 'SEÑA') nueva.monto = '';
        return nueva;
      })
    );
  }

  // Las líneas que se agregan son de saldo (la seña va en una sola línea)
  function agregarLinea() {
    setLineas((l) => [...l, { concepto: 'SALDO', idFormaPago: '', monto: '', nroComprobante: '' }]);
  }

  const hayLineaSena = lineas.some((l) => l.concepto === 'SEÑA');

  function quitarLinea(i: number) {
    setLineas((l) => l.filter((_, j) => j !== i));
  }

  const totalPago = redondear(lineas.reduce((s, l) => s + Number(l.monto || 0), 0));

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    for (const l of lineas) {
      if (!l.idFormaPago) return setError('Elegí la forma de pago de cada línea.');
      if (!(Number(l.monto) > 0)) return setError('Cada monto tiene que ser mayor que 0.');
      const forma = formas.find((f) => f.id === l.idFormaPago);
      if (forma && !esEfectivo(forma.nombre) && !l.nroComprobante.trim()) {
        return setError(`Ingresá el número de comprobante del pago con ${forma.nombre}.`);
      }
    }
    if (totalPago > restante) return setError(`El pago supera lo que falta pagar (${pesos(restante)}).`);

    setGuardando(true);
    try {
      const r = await fetch('/api/pagos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idReserva: idReserva ?? null,
          idEstadia: idEstadia ?? null,
          observacion,
          confirmado,
          detalles: lineas.map((l) => ({
            ...l,
            monto: l.concepto === 'SEÑA' && sena !== null ? sena : Number(l.monto),
          })),
        }),
      });
      const json = await r.json();
      if (!r.ok) {
        setError(json.error ?? 'No se pudo registrar el pago.');
        return;
      }
      onRegistrado(json.mensaje ?? 'Pago registrado.');
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h2>Registrar pago</h2>
      <p className="estado-detalle" style={{ marginBottom: 12 }}>
        Falta pagar {pesos(restante)}
        {sena !== null && ` · La seña es ${pesos(sena)} y se paga en un único pago`}
      </p>

      <table className="tabla">
        <thead>
          <tr>
            <th>Concepto</th>
            <th>Forma de pago</th>
            <th>Monto</th>
            <th>N° de operación / cupón</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {lineas.map((l, i) => {
            const forma = formas.find((f) => f.id === l.idFormaPago);
            const pideComprobante = forma ? !esEfectivo(forma.nombre) : false;
            return (
              <tr key={i}>
                <td>
                  {/* El concepto no se elige: si falta la seña es SEÑA; si ya está pagada (o es una estadía), SALDO */}
                  <b>{l.concepto === 'SEÑA' ? 'Seña' : 'Saldo'}</b>
                </td>
                <td>
                  <select
                    value={l.idFormaPago}
                    onChange={(e) => cambiar(i, { idFormaPago: e.target.value ? Number(e.target.value) : '' })}
                  >
                    <option value="">Elegir…</option>
                    {formas.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nombre}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {l.concepto === 'SEÑA' && sena !== null ? (
                    // La seña no se escribe: es el 30 % del total
                    <b title="La seña es el 30 % del total">{pesos(sena)}</b>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={l.monto}
                      onChange={(e) => cambiar(i, { monto: e.target.value === '' ? '' : Number(e.target.value) })}
                      style={{ width: 120 }}
                    />
                  )}
                </td>
                <td>
                  {pideComprobante ? (
                    <input
                      value={l.nroComprobante}
                      maxLength={50}
                      onChange={(e) => cambiar(i, { nroComprobante: e.target.value })}
                      placeholder="Obligatorio"
                    />
                  ) : (
                    <small>{forma ? 'No corresponde (efectivo)' : '-'}</small>
                  )}
                </td>
                <td>
                  {lineas.length > 1 && (
                    <button type="button" className="boton boton-secundario" onClick={() => quitarLinea(i)}>
                      Quitar
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* La seña se paga en una sola línea; el saldo se puede dividir en varias formas de pago */}
      {!hayLineaSena && (
        <div className="acciones" style={{ marginTop: 10 }}>
          <button type="button" className="boton boton-secundario" onClick={agregarLinea}>
            + Otra forma de pago
          </button>
        </div>
      )}

      <div className="campos" style={{ marginTop: 14 }}>
        <label>
          Observación (opcional)
          <input value={observacion} maxLength={255} onChange={(e) => setObservacion(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
          El pago ya está acreditado (si no, queda pendiente)
        </label>
      </div>

      <p className="capacidad">
        Total de este pago: <b>{pesos(totalPago)}</b>
      </p>

      {error && <p className="aviso">{error}</p>}

      <div className="acciones">
        <button type="submit" className="boton" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Registrar pago'}
        </button>
        <button type="button" className="boton boton-secundario" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
