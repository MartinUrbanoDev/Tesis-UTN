import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { validarCambio, TRANSICIONES, EstadoHabitacion } from '@/reglas/habitaciones'
import { usuarioDeLaSesion } from '@/lib/sesion'
import { RESERVA_ACTIVA } from '@/lib/disponibilidad'

type Contexto = {
    params: Promise<{ id: string }>
}

// PATCH: Cambiar el estado de una habitación.
// Controla la tabla de la sección 3.5 y la hora de limpieza (RN05),
// y guarda la fecha y hora del cambio (RN08).
export async function PATCH(
    request: Request,
    { params }: Contexto
) {
    try {
        // Solo el encargado con sesión iniciada puede cambiar el estado (RN04)
    if (!(await usuarioDeLaSesion())) {
        return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
    }
        const { id } = await params

        if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
            return NextResponse.json(
                { error: 'El id de la habitación no es válido' },
                { status: 400 }
            )
        }

        const body = await request.json()
        const destino = body.estado as EstadoHabitacion

        if (!destino || !(destino in TRANSICIONES)) {
            return NextResponse.json(
                { error: 'El estado indicado no existe' },
                { status: 400 }
            )
        }

        // Estado actual y minutos desde el último cambio (lo calcula la base)
        const actual = await pool.query(
            `SELECT
                e.codigo AS "estado",
                EXTRACT(EPOCH FROM (now() - h.fecha_hora_ultimo_cambio)) / 60 AS "minutos"
             FROM habitacion h
             INNER JOIN estado_habitacion e
                ON h.id_estado_habitacion = e.id_estado_habitacion
             WHERE h.id_habitacion = $1`,
            [id]
        )

        if (actual.rows.length === 0) {
            return NextResponse.json(
                { error: 'Habitación no encontrada' },
                { status: 404 }
            )
        }

        const { estado, minutos } = actual.rows[0]
        const error = validarCambio(estado, destino, Number(minutos))

        if (error) {
            return NextResponse.json({ error }, { status: 400 })
        }

        const result = await pool.query(
            `UPDATE habitacion
             SET id_estado_habitacion =
                    (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = $1),
                 fecha_hora_ultimo_cambio = now()
             WHERE id_habitacion = $2
             RETURNING id_habitacion AS "id",
                       fecha_hora_ultimo_cambio AS "fechaHoraUltimoCambio"`,
            [destino, id]
        )

        // RN21: si se clausura una habitación que tiene reservas futuras, el encargado debe reubicarlas
        let reservasAReubicar: unknown[] = []
        if (destino === 'CLAUSURADA') {
            const futuras = await pool.query(
                `SELECT r.id_reserva AS "id",
                        c.nombre || ' ' || c.apellido AS "cliente",
                        TO_CHAR(r.fecha_entrada, 'YYYY-MM-DD') AS "fechaEntrada",
                        TO_CHAR(r.fecha_salida, 'YYYY-MM-DD') AS "fechaSalida"
                 FROM reserva r
                 INNER JOIN detalle_reserva d ON d.id_reserva = r.id_reserva
                 INNER JOIN cliente c ON c.id_cliente = r.id_cliente
                 WHERE d.id_habitacion = $1
                   AND r.estado_reserva IN ('PENDIENTE', 'CONFIRMADA')
                   AND ${RESERVA_ACTIVA}
                   AND r.fecha_salida > CURRENT_DATE
                 ORDER BY r.fecha_entrada`,
                [id]
            )
            reservasAReubicar = futuras.rows
        }

        return NextResponse.json({
            mensaje: 'Estado actualizado correctamente',
            datos: { ...result.rows[0], estado: destino },
            reservasAReubicar
        })

    } catch (error) {
        console.error(error)

        return NextResponse.json(
            { error: 'No se pudo cambiar el estado' },
            { status: 500 }
        )
    }
}
