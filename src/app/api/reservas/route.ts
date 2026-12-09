import { NextRequest, NextResponse } from 'next/server';
import { habitacionesNoDisponibles, RESERVA_VENCIDA } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, fechaValida, leerJson, responderError } from '@/lib/transaccion';
import { CANALES, Canal, EstadoReserva, ETIQUETAS_RESERVA, redondear } from '@/reglas/reservas';

// GET /api/reservas[?estado=PENDIENTE] → listado de reservas con su cliente, total, lo pagado
// y si es una PENDIENTE vencida (RN25: el panel la muestra para pasarla a CANCELADA).
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
    const estado = request.nextUrl.searchParams.get('estado');
    if (estado && !(estado in ETIQUETAS_RESERVA)) throw new ErrorNegocio('El estado no existe.');

    const res = await enTransaccion((client) => client.query(
      `SELECT
         r.id_reserva AS "id",
         r.estado_reserva AS "estado",
         r.canal,
         TO_CHAR(r.fecha_entrada, 'YYYY-MM-DD') AS "fechaEntrada",
         TO_CHAR(r.fecha_salida, 'YYYY-MM-DD') AS "fechaSalida",
         r.fecha_creacion AS "fechaCreacion",
         c.dni AS "clienteDni",
         c.nombre || ' ' || c.apellido AS "cliente",
         (SELECT STRING_AGG(CASE WHEN h.tipo = 'DEPARTAMENTO' THEN 'Depto ' ELSE '' END || h.numero, ', ' ORDER BY h.tipo DESC, h.numero)
            FROM detalle_reserva d INNER JOIN habitacion h ON h.id_habitacion = d.id_habitacion
            WHERE d.id_reserva = r.id_reserva) AS "habitaciones",
         COALESCE((SELECT SUM(d.precio_noche * (r.fecha_salida - r.fecha_entrada))
                   FROM detalle_reserva d WHERE d.id_reserva = r.id_reserva), 0)::float8 AS "total",
         COALESCE((SELECT SUM(dp.monto) FROM detalle_pago dp INNER JOIN cabecera_pago cp ON cp.id_pago = dp.id_pago
                   WHERE cp.id_reserva = r.id_reserva AND cp.estado = 'CONFIRMADO'
                     AND dp.concepto IN ('SEÑA', 'SALDO')), 0)::float8 AS "pagado",
         ${RESERVA_VENCIDA} AS "vencida"
       FROM reserva r
       INNER JOIN cliente c ON c.id_cliente = r.id_cliente
       WHERE ($1::text IS NULL OR r.estado_reserva = $1::text)
       ORDER BY r.fecha_entrada DESC, r.id_reserva DESC`,
      [estado]
    ));

    return NextResponse.json({ datos: res.rows });
  } catch (error) {
    return responderError(error, 'No se pudieron obtener las reservas.');
  }
}

interface DetallePayload {
  idHabitacion?: number;
  cantPersonas?: number;
  precioNoche?: number;
}

interface ReservaPayload {
  idCliente?: number;
  fechaEntrada?: string;
  fechaSalida?: string;
  canal?: string;
  detalles?: DetallePayload[];
}

// POST /api/reservas → registra una reserva PENDIENTE (RN09, RN10, RN11, RN19, RN20, RN21, RN23, RN25)
export async function POST(request: Request) {
  try {
    const idUsuario = await exigirSesion();
    const body = await leerJson<ReservaPayload>(request);

    const idCliente = Number(body.idCliente);
    if (!Number.isInteger(idCliente) || idCliente <= 0) throw new ErrorNegocio('Elegí el cliente que hace la reserva.');

    const fechaEntrada = fechaValida(body.fechaEntrada, 'fecha de entrada');
    const fechaSalida = fechaValida(body.fechaSalida, 'fecha de salida');

    // RN23: la fecha de salida debe ser posterior a la fecha de entrada
    if (fechaSalida <= fechaEntrada) {
      throw new ErrorNegocio('La fecha de salida tiene que ser posterior a la fecha de entrada.');
    }

    // RN10: canal por el que llegó la solicitud
    const canal = String(body.canal ?? '') as Canal;
    if (!(canal in CANALES)) throw new ErrorNegocio('Elegí el canal por el que llegó la reserva.');

    // RN11: una o más habitaciones, sin repetir (DER: UNIQUE (id_reserva, id_habitacion))
    const detalles = Array.isArray(body.detalles) ? body.detalles : [];
    if (detalles.length === 0) throw new ErrorNegocio('Agregá al menos una habitación a la reserva.');

    const ids = detalles.map((d) => Number(d.idHabitacion));
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) throw new ErrorNegocio('Hay una habitación no válida.');
    if (new Set(ids).size !== ids.length) throw new ErrorNegocio('Hay una habitación repetida en la reserva.');

    for (const d of detalles) {
      const personas = Number(d.cantPersonas);
      const precio = Number(d.precioNoche);
      // DER DETALLE_RESERVA: cant_personas > 0, precio_noche >= 0
      if (!Number.isInteger(personas) || personas <= 0) throw new ErrorNegocio('La cantidad de personas tiene que ser mayor que 0.');
      if (!Number.isFinite(precio) || precio < 0) throw new ErrorNegocio('El precio por noche no puede ser negativo.');
    }

    const idReserva = await enTransaccion(async (client) => {
      // El cliente existe (DER: RESERVA.id_cliente FK → CLIENTE)
      const cli = await client.query('SELECT 1 FROM cliente WHERE id_cliente = $1', [idCliente]);
      if (cli.rows.length === 0) throw new ErrorNegocio('El cliente no existe.', 404);

      // No se reserva para fechas pasadas
      const hoy = await client.query<{ ok: boolean }>('SELECT $1::date >= CURRENT_DATE AS ok', [fechaEntrada]);
      if (!hoy.rows[0].ok) throw new ErrorNegocio('La fecha de entrada no puede ser anterior a hoy.');

      // Se bloquean las habitaciones elegidas mientras se controla
      const habs = await client.query<{ id_habitacion: number; tipo: string; numero: number; plazas: number }>(
        `SELECT id_habitacion, tipo, numero, plazas FROM habitacion
         WHERE id_habitacion = ANY($1::int[]) FOR UPDATE`,
        [ids]
      );
      if (habs.rows.length !== ids.length) throw new ErrorNegocio('Una de las habitaciones no existe.', 404);

      const noDisponibles = await habitacionesNoDisponibles(client, fechaEntrada, fechaSalida);

      for (const d of detalles) {
        const h = habs.rows.find((x) => Number(x.id_habitacion) === Number(d.idHabitacion))!;
        const nombre = h.tipo === 'DEPARTAMENTO' ? `El depto ${h.numero}` : `La habitación ${h.numero}`;

        // RN20, RN21 y RN24: no clausurada, sin reservas activas ni estadías que se crucen
        const motivo = noDisponibles.get(Number(h.id_habitacion));
        if (motivo) throw new ErrorNegocio(`${nombre} no está disponible: ${motivo.toLowerCase()}.`, 409);

        // RN19: la cantidad de personas no puede superar las plazas
        if (Number(d.cantPersonas) > Number(h.plazas)) {
          throw new ErrorNegocio(`${nombre} tiene ${h.plazas} plazas y se cargaron ${d.cantPersonas} personas.`);
        }
      }

      // RN10: la cabecera guarda cliente, fechas, canal y estado (arranca PENDIENTE)
      const nueva = await client.query<{ id_reserva: number }>(
        `INSERT INTO reserva (id_cliente, id_usuario, fecha_entrada, fecha_salida, canal)
         VALUES ($1, $2, $3::date, $4::date, $5)
         RETURNING id_reserva`,
        [idCliente, idUsuario, fechaEntrada, fechaSalida, canal]
      );
      const id = Number(nueva.rows[0].id_reserva);

      // RN11: un detalle por habitación, con su precio por noche y la cantidad de personas
      for (const d of detalles) {
        await client.query(
          `INSERT INTO detalle_reserva (id_reserva, id_habitacion, cant_personas, precio_noche)
           VALUES ($1, $2, $3, $4)`,
          [id, Number(d.idHabitacion), Number(d.cantPersonas), redondear(Number(d.precioNoche))]
        );
      }
      return id;
    });

    return NextResponse.json(
      {
        mensaje: 'Reserva registrada. Queda pendiente hasta que se pague la seña.',
        datos: { id: idReserva, estado: 'PENDIENTE' as EstadoReserva },
      },
      { status: 201 }
    );
  } catch (error) {
    return responderError(error, 'No se pudo registrar la reserva.');
  }
}
