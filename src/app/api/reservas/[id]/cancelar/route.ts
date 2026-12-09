import { NextResponse } from 'next/server';
import { totalesReserva } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, leerJson, responderError } from '@/lib/transaccion';
import { calcularDevolucion, esEfectivo, redondear } from '@/reglas/reservas';

type Contexto = { params: Promise<{ id: string }> };

interface CancelarPayload {
  motivo?: string;
  idFormaPago?: number;
  nroComprobante?: string;
}

// POST /api/reservas/[id]/cancelar
// RN27: al cancelar, el encargado registra la fecha, el motivo y su usuario. Si había seña confirmada,
// se aplica la política de cancelación: con 10 días o más de anticipación se devuelve toda la seña;
// con menos, la hostería la retiene toda (devuelto + retenido = seña confirmada).
// El saldo que ya se hubiera abonado se devuelve completo, porque el alojamiento no se prestó.
// Lo que se devuelve se registra en un único pago CONFIRMADO con concepto DEVOLUCION,
// con su forma de pago y su número de comprobante. Una cancelación registrada no se puede borrar.
export async function POST(request: Request, { params }: Contexto) {
  try {
    const idUsuario = await exigirSesion();
    const id = idValido((await params).id, 'de la reserva');
    const body = await leerJson<CancelarPayload>(request);

    const motivo = String(body.motivo ?? '').trim();
    if (!motivo) throw new ErrorNegocio('Escribí el motivo de la cancelación.');
    if (motivo.length > 255) throw new ErrorNegocio('El motivo es demasiado largo (máximo 255 caracteres).');

    const resultado = await enTransaccion(async (client) => {
      const res = await client.query<{ estado_reserva: string; dias: number }>(
        `SELECT estado_reserva, (fecha_entrada - CURRENT_DATE) AS dias
         FROM reserva WHERE id_reserva = $1 FOR UPDATE`,
        [id]
      );
      const r = res.rows[0];
      if (!r) throw new ErrorNegocio('Reserva no encontrada.', 404);
      if (!['PENDIENTE', 'CONFIRMADA'].includes(r.estado_reserva)) {
        throw new ErrorNegocio('Solo se puede cancelar una reserva pendiente o confirmada.', 409);
      }

      // Integridad (RN27): un pago sin confirmar tiene que resolverse antes (confirmarlo o anularlo)
      const t = await totalesReserva(client, id);
      if (t.senaSinConfirmar > 0 || t.saldoSinConfirmar > 0) {
        throw new ErrorNegocio('Hay un pago sin confirmar. Confirmalo o anulalo antes de cancelar.', 409);
      }

      const { devuelto, retenido, porcentaje } = calcularDevolucion(t.senaPagada, Number(r.dias));
      // RN27: el saldo abonado se devuelve completo; no forma parte de lo devuelto o retenido de la seña
      const saldoDevuelto = t.saldoPagado;
      const totalADevolver = redondear(devuelto + saldoDevuelto);

      // Lo que se devuelve se registra como un único pago DEVOLUCION
      if (totalADevolver > 0) {
        const idForma = Number(body.idFormaPago);
        if (!Number.isInteger(idForma) || idForma <= 0) {
          throw new ErrorNegocio('Elegí la forma de pago de la devolución.');
        }
        const fp = await client.query<{ nombre: string; activo: boolean }>(
          'SELECT nombre, activo FROM forma_pago WHERE id_forma_pago = $1',
          [idForma]
        );
        if (!fp.rows[0]) throw new ErrorNegocio('La forma de pago no existe.', 404);
        if (!fp.rows[0].activo) throw new ErrorNegocio('Esa forma de pago está inactiva.');

        const efectivo = esEfectivo(fp.rows[0].nombre);
        const nro = String(body.nroComprobante ?? '').trim();
        if (!efectivo && !nro) throw new ErrorNegocio('Ingresá el número de comprobante de la devolución.');
        if (nro.length > 50) throw new ErrorNegocio('El número de comprobante es demasiado largo.');

        const pago = await client.query<{ id_pago: number }>(
          `INSERT INTO cabecera_pago (id_reserva, id_usuario, estado, observacion)
           VALUES ($1, $2, 'CONFIRMADO', $3)
           RETURNING id_pago`,
          [id, idUsuario, saldoDevuelto > 0 ? 'Devolución por cancelación (seña y saldo)' : 'Devolución de seña por cancelación']
        );
        await client.query(
          `INSERT INTO detalle_pago (id_pago, id_forma_pago, concepto, monto, nro_comprobante)
           VALUES ($1, $2, 'DEVOLUCION', $3, $4)`,
          [pago.rows[0].id_pago, idForma, totalADevolver, efectivo ? null : nro]
        );
      }

      await client.query(
        `UPDATE reserva
         SET estado_reserva = 'CANCELADA',
             fecha_cancelacion = now(),
             motivo_cancelacion = $2,
             id_usuario_cancelacion = $3,
             monto_sena_devuelto = $4,
             monto_sena_retenido = $5
         WHERE id_reserva = $1`,
        [id, motivo, idUsuario, devuelto, retenido]
      );

      return { senaPagada: t.senaPagada, porcentaje, devuelto, retenido, saldoDevuelto, totalADevolver };
    });

    return NextResponse.json({ mensaje: 'Reserva cancelada.', datos: resultado });
  } catch (error) {
    return responderError(error, 'No se pudo cancelar la reserva.');
  }
}
