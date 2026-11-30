import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'

type Contexto = {
    params: Promise<{ id: string }>
}

// Controla que el id sea un número entero positivo
function idValido(id: string): boolean {
    return Number.isInteger(Number(id)) && Number(id) > 0
}

// GET: Buscar una habitación por ID
export async function GET(
    request: Request,
    { params }: Contexto
) {
    try {
        const { id } = await params

        if (!idValido(id)) {
            return NextResponse.json(
                { error: 'El id de la habitación no es válido' },
                { status: 400 }
            )
        }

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

// PUT: Modificar los datos del inventario de una habitación.
// El estado NO se cambia acá: se cambia con PATCH /api/habitaciones/[id]/estado,
// que controla la tabla de la sección 3.5 y la hora de limpieza (RN05).
export async function PUT(
    request: Request,
    { params }: Contexto
) {
    try {
        const { id } = await params

        if (!idValido(id)) {
            return NextResponse.json(
                { error: 'El id de la habitación no es válido' },
                { status: 400 }
            )
        }

        const body = await request.json()

        const {
            numero,
            cantidad_camas,
            plazas,
            precio_base
        } = body

        if (
            numero == null ||
            cantidad_camas == null ||
            plazas == null ||
            precio_base == null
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
            Number(precio_base) < 0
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
                 precio_base = $4
             WHERE id_habitacion = $5
             RETURNING *`,
            [
                Number(numero),
                Number(cantidad_camas),
                Number(plazas),
                Number(precio_base),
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

        if ((error as { code?: string }).code === '23505') {
            return NextResponse.json(
                { error: 'Ya existe una habitación con ese número' },
                { status: 409 }
            )
        }

        return NextResponse.json(
            { error: 'No se pudo modificar la habitación' },
            { status: 500 }
        )
    }
}

// No hay DELETE: las habitaciones no se borran, se clausuran (RN06).