import { NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { RESERVA_VENCIDA, pagosEstadia, totalEstadia, totalesReserva } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, leerJson, responderError } from '@/lib/transaccion';
import { AVISO_RESERVA_VENCIDA, esEfectivo, montoSena, redondear } from '@/reglas/reservas';

interface DetallePagoPayload {
  concepto?: string;
  monto?: number;
  idFormaPago?: number;
  nroComprobante?: string;
}

interface PagoPayload {
  idReserva?: number | null;
  idEstadia?: number | null;
  observacion?: string;
  confirmado?: boolean; // false = PENDIENTE (por ejemplo, una transferencia sin acreditar)
  detalles?: DetallePagoPayload[];
}

// Valida los detalles: forma de pago activa, comprobante en transferencias y tarjetas (RN12)
async function validarDetalles(client: PoolClient, detalles: DetallePagoPayload[]) {
  const ids = [...new Set(detalles.map((d) => Number(d.idFormaPago)))];
  const formas = await client.query<{ id_forma_pago: number; nombre: string; activo: boolean }>(
    'SELECT id_forma_pago, nombre, activo FROM forma_pago WHERE id_forma_pago = ANY($1::int[])',
    [ids]
  );

  return detalles.map((d) => {
    const concepto = String(d.concepto ?? '');
    const monto = redondear(Number(d.monto));
    const fp = formas.rows.find((f) => Number(f.id_forma_pago) === Number(d.idFormaPago));
    const nro = String(d.nroComprobante ?? '').trim();

    if (!['SEÑA', 'SALDO'].includes(concepto)) {
      throw new ErrorNegocio('El concepto de cada línea tiene que ser seña o saldo.');
    }
    // DER DETALLE_PAGO: monto > 0
    if (!Number.isFinite(monto) || monto <= 0) throw new ErrorNegocio('Cada monto tiene que ser mayor que 0.');
    if (!fp) throw new ErrorNegocio('Elegí una forma de pago válida en cada línea.');
    // RN12: las formas de pago inactivas no se usan en pagos nuevos
    if (!fp.activo) throw new ErrorNegocio(`La forma de pago "${fp.nombre}" está inactiva.`);
    // RN12: en transferencias y tarjetas se registra el número de operación o de cupón
    const efectivo = esEfectivo(fp.nombre);
    if (!efectivo && !nro) throw new ErrorNegocio(`Ingresá el número de comprobante del pago con ${fp.nombre}.`);
    if (nro.length > 50) throw new ErrorNegocio('El número de comprobante es demasiado largo.');

    return { concepto, monto, idFormaPago: Number(fp.id_forma_pago), nroComprobante: efectivo ? null : nro };
  });
}

// POST /api/pagos → registra un pago de una reserva o de una estadía sin reserva (RN12 y RN13)
export async function POST(request: Request) {
  try {
    const idUsuario = await exigirSesion();
    const body = await leerJson<PagoPayload>(request);

    const idReserva = body.idReserva ? Number(body.idReserva) : null;
    const idEstadia = body.idEstadia ? Number(body.idEstadia) : null;
    // DER CABECERA_PAGO: cada pago corresponde a una reserva o a una estadía, nunca a las dos
    if ((idReserva === null) === (idEstadia === null)) {
      throw new ErrorNegocio('El pago tiene que corresponder a una reserva o a una estadía.');
    }

    const observacion = String(body.observacion ?? '').trim();
    if (observacion.length > 255) throw new ErrorNegocio('La observación es demasiado larga.');
    const confirmado = body.confirmado !== false;

    const crudos = Array.isArray(body.detalles) ? body.detalles : [];
    if (crudos.length === 0) throw new ErrorNegocio('Agregá al menos una línea de pago.');

    const resultado = await enTransaccion(async (client) => {
      const detalles = await validarDetalles(client, crudos);
      const montoNuevo = redondear(detalles.reduce((s, d) => s + d.monto, 0));
      const senaNueva = redondear(detalles.filter((d) => d.concepto === 'SEÑA').reduce((s, d) => s + d.monto, 0));

      let total = 0;
      let pagadoAntes = 0;
      let confirmaReserva = false;

      if (idReserva !== null) {
        const res = await client.query<{ estado_reserva: string; vencida: boolean }>(
          `SELECT r.estado_reserva, ${RESERVA_VENCIDA} AS vencida
           FROM reserva r WHERE r.id_reserva = $1 FOR UPDATE`,
          [idReserva]
        );
        const r = res.rows[0];
        if (!r) throw new ErrorNegocio('Reserva no encontrada.', 404);
        if (['CANCELADA', 'NO_PRESENTADO'].includes(r.estado_reserva)) {
          throw new ErrorNegocio('No se pueden registrar pagos en una reserva cancelada o no presentada.', 409);
        }
        if (r.vencida) {
          // RN25: una reserva pendiente vencida no se puede confirmar
          throw new ErrorNegocio(AVISO_RESERVA_VENCIDA, 409);
        }

        const t = await totalesReserva(client, idReserva);
        total = t.total;
        // Para no superar el total se cuentan todos los pagos no anulados (confirmados y pendientes)
        pagadoAntes = t.comprometido;
        const sena = montoSena(total);
        const senaRegistrada = redondear(t.senaPagada + t.senaSinConfirmar);

        if (senaNueva > 0) {
          // RN12: la seña se abona en un único pago
          if (senaRegistrada > 0) throw new ErrorNegocio('La seña de esta reserva ya está registrada.');
          // RN13: la seña equivale al 30 % del total
          // (se compara con tolerancia de 1 centavo para evitar diferencias de redondeo)
          if (Math.abs(senaNueva - sena) >= 0.01) {
            throw new ErrorNegocio(
              `La seña tiene que ser el 30 % del total: $${sena.toLocaleString('es-AR')} ` +
                `(se ingresaron $${senaNueva.toLocaleString('es-AR')}).`
            );
          }
          // El pago de la seña confirma la reserva (RN13)
          confirmaReserva = confirmado && r.estado_reserva === 'PENDIENTE';
        } else if (senaRegistrada === 0) {
          // RN13: primero se paga la seña; el 70 % restante se abona como saldo
          throw new ErrorNegocio('Primero hay que registrar la seña de la reserva.');
        }
      } else {
        const res = await client.query<{ id_reserva: number | null }>(
          'SELECT id_reserva FROM estadia WHERE id_estadia = $1 FOR UPDATE',
          [idEstadia]
        );
        const e = res.rows[0];
        if (!e) throw new ErrorNegocio('Estadía no encontrada.', 404);
        // RN12: si la estadía viene de una reserva, sus pagos se siguen registrando en la reserva
        if (e.id_reserva !== null) {
          throw new ErrorNegocio('Esta estadía viene de una reserva: el pago se registra en la reserva.', 409);
        }
        // RN12: las estadías sin reserva no llevan seña; todos los detalles son SALDO
        if (senaNueva > 0) throw new ErrorNegocio('Las estadías sin reserva no llevan seña: todo es saldo.');

        total = await totalEstadia(client, idEstadia!);
        pagadoAntes = (await pagosEstadia(client, idEstadia!)).comprometido;
      }

      // RN12: la suma de los pagos no anulados no puede superar el total
      const pagadoDespues = redondear(pagadoAntes + montoNuevo);
      if (pagadoDespues > total) {
        const falta = redondear(total - pagadoAntes);
        throw new ErrorNegocio(`El pago supera el total. Falta pagar $${falta.toLocaleString('es-AR')}.`);
      }

      // RN12: el estado describe solo esta operación: PENDIENTE (sin acreditar) o CONFIRMADO (acreditado).
      // Lo que lleva pagado la reserva es el saldo acumulado, que se calcula aparte.
      const estado = confirmado ? 'CONFIRMADO' : 'PENDIENTE';

      const cab = await client.query<{ id_pago: number }>(
        `INSERT INTO cabecera_pago (id_reserva, id_estadia, id_usuario, estado, observacion)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id_pago`,
        [idReserva, idEstadia, idUsuario, estado, observacion || null]
      );
      const idPago = Number(cab.rows[0].id_pago);

      for (const d of detalles) {
        await client.query(
          `INSERT INTO detalle_pago (id_pago, id_forma_pago, concepto, monto, nro_comprobante)
           VALUES ($1, $2, $3, $4, $5)`,
          [idPago, d.idFormaPago, d.concepto, d.monto, d.nroComprobante]
        );
      }

      // RN13: el pago de la seña confirma la reserva (PENDIENTE → CONFIRMADA); no crea una estadía
      if (confirmaReserva) {
        await client.query(`UPDATE reserva SET estado_reserva = 'CONFIRMADA' WHERE id_reserva = $1`, [idReserva]);
      }

      return { id: idPago, estado, monto: montoNuevo, reservaConfirmada: confirmaReserva };
    });

    return NextResponse.json(
      {
        mensaje: resultado.reservaConfirmada
          ? 'Pago registrado. La reserva quedó confirmada.'
          : 'Pago registrado correctamente.',
        datos: resultado,
      },
      { status: 201 }
    );
  } catch (error) {
    return responderError(error, 'No se pudo registrar el pago.');
  }
}
