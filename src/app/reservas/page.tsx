'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CANALES, Canal, EstadoReserva, ETIQUETAS_RESERVA } from '@/reglas/reservas';
import { fecha, pesos } from '@/lib/formato';
import '../habitaciones/habitaciones.css';

interface ReservaFila {
  id: number;
  estado: EstadoReserva;
  canal: Canal;
  fechaEntrada: string;
  fechaSalida: string;
  cliente: string;
  clienteDni: string;
  habitaciones: string | null;
  total: number;
  pagado: number;
  vencida: boolean;
}

const FILTROS: { valor: EstadoReserva | ''; texto: string }[] = [
  { valor: '', texto: 'Todas' },
  { valor: 'PENDIENTE', texto: 'Pendientes' },
  { valor: 'CONFIRMADA', texto: 'Confirmadas' },
  { valor: 'CONCRETADA', texto: 'Concretadas' },
  { valor: 'NO_PRESENTADO', texto: 'No presentado' },
  { valor: 'CANCELADA', texto: 'Canceladas' },
];

// Listado de reservas con su estado (RN13).
// Las PENDIENTES que pasaron 48 horas sin seña se marcan como vencidas para pasarlas a CANCELADA (RN25).
export default function ReservasPage() {
  const [filtro, setFiltro] = useState<EstadoReserva | ''>('');
  const [lista, setLista] = useState<ReservaFila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const url = filtro ? `/api/reservas?estado=${filtro}` : '/api/reservas';
    fetch(url, { cache: 'no-store' })
      .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
      .then(({ ok, json }) => {
        if (!ok) throw new Error(json.error ?? 'No se pudieron cargar las reservas.');
        setLista(json.datos);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setCargando(false));
  }, [filtro]);

  const vencidas = lista.filter((r) => r.vencida);

  return (
    <main className="pagina">
      <h1 className="titulo">Reservas</h1>
      <p className="subtitulo">Reservas de habitaciones y departamentos, con su estado y sus pagos.</p>

      <div className="barra" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="pestanas">
          {FILTROS.map((f) => (
            <button
              key={f.valor || 'todas'}
              className={filtro === f.valor ? 'pestana activa' : 'pestana'}
              onClick={() => {
                setCargando(true);
                setFiltro(f.valor);
              }}
            >
              {f.texto}
            </button>
          ))}
        </div>
        <Link href="/reservas/nueva" className="boton">
          + Nueva reserva
        </Link>
      </div>

      {vencidas.length > 0 && (
        <p className="aviso">
          ⚠ {vencidas.length === 1 ? 'Hay 1 reserva pendiente vencida' : `Hay ${vencidas.length} reservas pendientes vencidas`}:
          pasaron 48 horas sin pagar la seña y ya no bloquean las habitaciones. Entrá a cada una para cancelarla.
        </p>
      )}

      {error && <p className="aviso">{error}</p>}

      {cargando ? (
        <p>Cargando reservas…</p>
      ) : lista.length === 0 ? (
        <p>No hay reservas{filtro ? ' con ese estado' : ''}.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>N°</th>
              <th>Cliente</th>
              <th>Entrada</th>
              <th>Salida</th>
              <th>Habitaciones</th>
              <th>Canal</th>
              <th>Total</th>
              <th>Pagado</th>
              <th>Estado</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((r) => (
              <tr key={r.id} className={r.vencida ? 'fila-vencida' : undefined}>
                <td>{r.id}</td>
                <td>
                  {r.cliente}
                  <div>
                    <small>DNI {r.clienteDni}</small>
                  </div>
                </td>
                <td>{fecha(r.fechaEntrada)}</td>
                <td>{fecha(r.fechaSalida)}</td>
                <td>{r.habitaciones ?? '-'}</td>
                <td>{CANALES[r.canal] ?? r.canal}</td>
                <td>{pesos(r.total)}</td>
                <td>{pesos(r.pagado)}</td>
                <td>
                  <span className={`estado-reserva ${r.estado}`}>{ETIQUETAS_RESERVA[r.estado]}</span>
                  {r.vencida && <div className="estado-detalle">Vencida</div>}
                </td>
                <td>
                  <Link href={`/reservas/${r.id}`} className="boton boton-secundario">
                    Ver
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
