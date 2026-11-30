
import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'

type Contexto = {
    params: Promise<{ id: string }>
}

// GET: Buscar una habitación por ID
export async function GET(
    request: Request,
    { params }: Contexto
) {
    try {
        const { id } = await params

        const result = await pool.query(
            `SELECT * FROM habitacion
             WHERE id_habitacion = $1`,
            [id]
        )

        if (result.rows.length === 0) {
            return NextResponse.json(
                { error: 'Habitación no encontrada' },
                { status: 404 }
            )
        }

        return NextResponse.json(result.rows[0])

    } catch (error) {
        console.error(error)

        return NextResponse.json(
            { error: 'Error al buscar habitación' },
            { status: 500 }
        )
    }
}

// PUT: Modificar una habitación
export async function PUT(
    request: Request,
    { params }: Contexto
) {
    try {
        const { id } = await params
        const body = await request.json()

        const {
            numero,
            cantidad_camas,
            plazas,
            precio_base,
            id_estado_habitacion
        } = body

        if (
            numero == null ||
            cantidad_camas == null ||
            plazas == null ||
            precio_base == null ||
            id_estado_habitacion == null
        ) {
            return NextResponse.json(
                { error: 'Todos los campos son obligatorios' },
                { status: 400 }
            )
        }

        if (
            !Number.isInteger(Number(numero)) ||
            Number(numero) <= 0 ||
            !Number.isInteger(Number(cantidad_camas)) ||
            Number(cantidad_camas) <= 0 ||
            !Number.isInteger(Number(plazas)) ||
            Number(plazas) <= 0 ||
            !Number.isFinite(Number(precio_base)) ||
            Number(precio_base) < 0 ||
            !Number.isInteger(Number(id_estado_habitacion))
        ) {
            return NextResponse.json(
                { error: 'Los datos ingresados no son válidos' },
                { status: 400 }
            )
        }

        const result = await pool.query(
            `UPDATE habitacion
             SET numero = $1,
                 cantidad_camas = $2,
                 plazas = $3,
                 precio_base = $4,
                 id_estado_habitacion = $5
             WHERE id_habitacion = $6
             RETURNING *`,
            [
                Number(numero),
                Number(cantidad_camas),
                Number(plazas),
                Number(precio_base),
                Number(id_estado_habitacion),
                id
            ]
        )

        if (result.rows.length === 0) {
            return NextResponse.json(
                { error: 'Habitación no encontrada' },
                { status: 404 }
            )
        }

        return NextResponse.json({
            mensaje: 'Habitación modificada correctamente',
            datos: result.rows[0]
        })

    } catch (error) {
        console.error(error)

        return NextResponse.json(
            { error: 'No se pudo modificar la habitación' },
            { status: 500 }
        )
    }
}

// DELETE: Eliminar una habitación
export async function DELETE(
    request: Request,
    { params }: Contexto
) {
    try {
        const { id } = await params

        const result = await pool.query(
            `DELETE FROM habitacion
             WHERE id_habitacion = $1
             RETURNING *`,
            [id]
        )

        if (result.rows.length === 0) {
            return NextResponse.json(
                { error: 'Habitación no encontrada' },
                { status: 404 }
            )
        }

        return NextResponse.json({
            mensaje: 'Habitación eliminada correctamente'
        })

    } catch (error) {
        console.error(error)

        return NextResponse.json(
            { error: 'No se pudo eliminar la habitación. Puede tener registros relacionados.' },
            { status: 500 }
        )
    }
}
