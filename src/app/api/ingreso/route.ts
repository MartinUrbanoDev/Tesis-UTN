import { NextResponse } from 'next/server';
import { habitacionesNoDisponibles } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, leerJson, responderError } from '@/lib/transaccion';

// Check-in (RN13, RN14, RN15, RN16, RN19, RN22, RN24, RN26).
// Puede ser una estadía sin reserva (RN14) o el check-in de una reserva confirmada (RN13).
// Guarda en una sola transacción: huéspedes nuevos, ESTADIA y un DETALLE_ESTADIA por huésped,
// y pasa las habitaciones a OCUPADA (RN04 y RN08). Si viene de una reserva, la reserva pasa a CONCRETADA.

interface HuespedPayload {
  idHuesped: number | null; // null = huésped nuevo
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
  idHabitacion: number | null;
}

interface IngresoPayload {
  idReserva?: number | null;
  dniResponsable?: string;
  fechaSalidaPrevista?: string;
  huespedes?: HuespedPayload[];
}

// DNI como texto, sin puntos ni espacios (DER: HUESPED.dni VARCHAR(20))
function limpiarDni(dni: unknown): string {
  return String(dni ?? '').replace(/[.\s]/g, '').toUpperCase();
}

export async function POST(request: Request) {
  try {
    // Solo el encargado con sesión iniciada registra ingresos (RN04 y RN07)
    const idUsuario = await exigirSesion();
    const body = await leerJson<IngresoPayload>(request);

    const idReserva = body.idReserva ? Number(body.idReserva) : null;
    if (idReserva !== null && (!Number.isInteger(idReserva) || idReserva <= 0)) {
      throw new ErrorNegocio('La reserva no es válida.');
    }
    const dniResponsable = limpiarDni(body.dniResponsable);
    const huespedes = Array.isArray(body.huespedes) ? body.huespedes : [];

    // ----- Controles antes de tocar la base -----

    // Una estadía incluye uno o más huéspedes (RN16)
    if (huespedes.length === 0) throw new ErrorNegocio('Agregá al menos un huésped.');

    // Sin huéspedes repetidos (DER: DETALLE_ESTADIA UNIQUE (id_estadia, id_huesped, fecha_desde))
    const dnis = huespedes.map((h) => limpiarDni(h.dni));
    if (dnis.some((d) => !d)) throw new ErrorNegocio('Todos los huéspedes tienen que tener DNI.');
    if (new Set(dnis).size !== dnis.length) throw new ErrorNegocio('Hay un huésped repetido en la lista.');

    // Un único responsable, que figura entre los huéspedes (RN14)
    if (!dniResponsable || !dnis.includes(dniResponsable)) {
      throw new ErrorNegocio('Elegí un huésped responsable que figure en la estadía.');
    }

    // Cada huésped asignado a una habitación (RN22)
    if (huespedes.some((h) => !Number.isInteger(Number(h.idHabitacion)) || Number(h.idHabitacion) <= 0)) {
      throw new ErrorNegocio('Asigná una habitación a cada huésped.');
    }

    const resultado = await enTransaccion(async (client) => {
      let fechaSalidaPrevista: string;
      let habitacionesReservadas: number[] = [];

      if (idReserva !== null) {
        // ----- Check-in de una reserva (RN13, RN22, RN26) -----
        const res = await client.query<{ estado_reserva: string; salida: string; en_fecha: boolean; ya_tiene_estadia: boolean }>(
          `SELECT r.estado_reserva,
                  TO_CHAR(r.fecha_salida, 'YYYY-MM-DD') AS salida,
                  (CURRENT_DATE >= r.fecha_entrada AND CURRENT_DATE < r.fecha_salida) AS en_fecha,
                  EXISTS (SELECT 1 FROM estadia es WHERE es.id_reserva = r.id_reserva) AS ya_tiene_estadia
           FROM reserva r WHERE r.id_reserva = $1 FOR UPDATE`,
          [idReserva]
        );
        const r = res.rows[0];
        if (!r) throw new ErrorNegocio('Reserva no encontrada.', 404);
        // RN13: el pago de la seña confirma la reserva; una reserva genera como máximo una estadía
        if (r.ya_tiene_estadia || r.estado_reserva === 'CONCRETADA') {
          throw new ErrorNegocio('Esta reserva ya tiene su check-in registrado.', 409);
        }
        if (r.estado_reserva !== 'CONFIRMADA') {
          throw new ErrorNegocio('Solo se puede hacer el check-in de una reserva confirmada (con la seña pagada).', 409);
        }
        if (!r.en_fecha) {
          throw new ErrorNegocio('El check-in se hace a partir de la fecha de entrada de la reserva.', 409);
        }

        // RN26: si la estadía viene de una reserva, la fecha de salida prevista es la de la reserva
        fechaSalidaPrevista = r.salida;

        // RN22: si la estadía viene de una reserva, se usan las habitaciones reservadas
        const det = await client.query<{ id_habitacion: number }>(
          'SELECT id_habitacion FROM detalle_reserva WHERE id_reserva = $1',
          [idReserva]
        );
        habitacionesReservadas = det.rows.map((d) => Number(d.id_habitacion));
        if (huespedes.some((h) => !habitacionesReservadas.includes(Number(h.idHabitacion)))) {
          throw new ErrorNegocio('En el check-in de una reserva solo se usan las habitaciones reservadas.');
        }
      } else {
        // ----- Estadía sin reserva (RN14 y RN26): la fecha de salida prevista la carga el encargado -----
        fechaSalidaPrevista = String(body.fechaSalidaPrevista ?? '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaSalidaPrevista)) {
          throw new ErrorNegocio('La fecha de salida prevista es obligatoria.');
        }
      }

      // La salida prevista tiene que ser posterior al check-in
      // (RN26 y DER: CHECK fecha_salida_prevista > CAST(check_in AS DATE))
      const fechaRes = await client.query<{ valida: boolean; hoy: string }>(
        `SELECT $1::date > CURRENT_DATE AS valida, TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`,
        [fechaSalidaPrevista]
      );
      if (!fechaRes.rows[0].valida) {
        throw new ErrorNegocio('La fecha de salida prevista tiene que ser posterior a hoy.');
      }
      const hoy = fechaRes.rows[0].hoy;

      // ----- Habitaciones: existen, están LIBRES y alcanzan las plazas -----
      const idsHabitacion = [...new Set(huespedes.map((h) => Number(h.idHabitacion)))];

      // RN14 y RN24: una estadía no puede ocupar una habitación reservada en ningún día de su período
      // (sin contar la reserva que dio origen a la estadía)
      const noDisponibles = await habitacionesNoDisponibles(client, hoy, fechaSalidaPrevista, {
        excluirReserva: idReserva,
      });

      for (const idHab of idsHabitacion) {
        const habRes = await client.query<{ tipo: string; numero: number; plazas: number; codigo: string }>(
          `SELECT h.tipo, h.numero, h.plazas, e.codigo
           FROM habitacion h
           INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
           WHERE h.id_habitacion = $1
           FOR UPDATE OF h`,
          [idHab]
        );
        const hab = habRes.rows[0];
        if (!hab) throw new ErrorNegocio('Una de las habitaciones elegidas no existe.');

        const nombreHab = hab.tipo === 'DEPARTAMENTO' ? `El depto ${hab.numero}` : `La habitación ${hab.numero}`;

        // Solo se asignan habitaciones LIBRES: ni en limpieza (RN05), ni clausuradas (RN21), ni ocupadas
        if (hab.codigo === 'EN_LIMPIEZA') {
          throw new ErrorNegocio(`${nombreHab} todavía no está disponible: está en limpieza.`, 409);
        }
        if (hab.codigo === 'CLAUSURADA') {
          throw new ErrorNegocio(`${nombreHab} todavía no está disponible: está clausurada.`, 409);
        }
        if (hab.codigo !== 'LIBRE') throw new ErrorNegocio(`${nombreHab} no está disponible.`, 409);

        // RN24: reservada en alguna fecha del período previsto
        const motivo = noDisponibles.get(idHab);
        if (motivo) {
          throw new ErrorNegocio(`${nombreHab} no está disponible hasta la fecha de salida: ${motivo.toLowerCase()}.`, 409);
        }

        // No más huéspedes que plazas (RN19)
        const cantidad = huespedes.filter((h) => Number(h.idHabitacion) === idHab).length;
        if (cantidad > Number(hab.plazas)) {
          throw new ErrorNegocio(`${nombreHab} tiene ${hab.plazas} plazas y se asignaron ${cantidad} huéspedes.`);
        }
      }

      // ----- Huéspedes: se usa el existente o se crea el nuevo -----
      const idPorDni = new Map<string, number>();

      for (const h of huespedes) {
        const dni = limpiarDni(h.dni);
        const existente = await client.query<{ id_huesped: number }>('SELECT id_huesped FROM huesped WHERE dni = $1', [dni]);

        if (existente.rows[0]) {
          // Si ya existe, se usa tal cual: sus datos se guardan una sola vez (RN17)
          idPorDni.set(dni, Number(existente.rows[0].id_huesped));
          continue;
        }

        // Huésped nuevo: nombre y apellido obligatorios (DER: HUESPED)
        const nombre = String(h.nombre ?? '').trim();
        const apellido = String(h.apellido ?? '').trim();
        const telefono = h.telefono ? String(h.telefono).trim() : null;
        if (!nombre || !apellido) {
          throw new ErrorNegocio(`Faltan el nombre o el apellido del huésped con DNI ${dni}.`);
        }

        const nuevo = await client.query<{ id_huesped: number }>(
          `INSERT INTO huesped (dni, nombre, apellido, telefono) VALUES ($1, $2, $3, $4) RETURNING id_huesped`,
          [dni, nombre, apellido, telefono]
        );
        idPorDni.set(dni, Number(nuevo.rows[0].id_huesped));
      }

      // ----- Estadía: EN_CURSO, check-in = ahora (DER: ESTADIA) -----
      const estadiaRes = await client.query<{ id_estadia: number }>(
        `INSERT INTO estadia (id_reserva, id_usuario, id_huesped_responsable, fecha_salida_prevista, check_in, estado)
         VALUES ($1, $2, $3, $4::date, NOW(), 'EN_CURSO')
         RETURNING id_estadia`,
        [idReserva, idUsuario, idPorDni.get(dniResponsable), fechaSalidaPrevista]
      );
      const idEstadia = Number(estadiaRes.rows[0].id_estadia);

      // ----- Un detalle por huésped con su habitación (RN16 y RN22; DER: DETALLE_ESTADIA) -----
      for (const h of huespedes) {
        await client.query(
          `INSERT INTO detalle_estadia (id_estadia, id_huesped, id_habitacion, fecha_desde) VALUES ($1, $2, $3, NOW())`,
          [idEstadia, idPorDni.get(limpiarDni(h.dni)), Number(h.idHabitacion)]
        );
      }

      // ----- Las habitaciones pasan a OCUPADA y se guarda la fecha y hora del cambio (RN04 y RN08) -----
      await client.query(
        `UPDATE habitacion
         SET id_estado_habitacion = (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = 'OCUPADA'),
             fecha_hora_ultimo_cambio = NOW()
         WHERE id_habitacion = ANY($1::int[])`,
        [idsHabitacion]
      );

      // RN13: al hacer el check-in, la reserva pasa a CONCRETADA
      if (idReserva !== null) {
        await client.query(`UPDATE reserva SET estado_reserva = 'CONCRETADA' WHERE id_reserva = $1`, [idReserva]);
      }

      return idEstadia;
    });

    return NextResponse.json(
      {
        mensaje: idReserva !== null
          ? 'Check-in registrado. La reserva quedó concretada.'
          : 'Ingreso registrado correctamente.',
        idEstadia: resultado,
      },
      { status: 201 }
    );
  } catch (error) {
    return responderError(error, 'No se pudo registrar el ingreso.');
  }
}
