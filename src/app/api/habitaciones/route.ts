
import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'

// GET: Obtener todas las habitaciones
export async function GET() {
    try {
        const result = await pool.query(`
            SELECT
                h.*,
                e.codigo AS estado_codigo,
                e.descripcion AS estado_descripcion,
                e.color AS estado_color
            FROM habitacion h
            INNER JOIN estado_habitacion e
                ON h.id_estado_habitacion = e.id_estado_habitacion
            ORDER BY h.numero ASC
        `)

        return NextResponse.json({
            mensaje: 'Habitaciones obtenidas correctamente',
            datos: result.rows
        })

    } catch (error) {
        console.error('Error:', error)

        return NextResponse.json(
            { error: 'No se pudieron obtener las habitaciones' },
            { status: 500 }
        )
    }
}

// POST: Registrar una habitación
export async function POST(request: Request) {
    try {
        const body = await request.json()

        const {
            numero,
            cantidad_camas,
            plazas,
            precio_base,
            id_estado_habitacion
        } = body

        // Validar campos obligatorios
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

        // Validar cantidades y precios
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
            `INSERT INTO habitacion
            (numero, cantidad_camas, plazas, precio_base,
             id_estado_habitacion)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [
                Number(numero),
                Number(cantidad_camas),
                Number(plazas),
                Number(precio_base),
                Number(id_estado_habitacion)
            ]
        )

        return NextResponse.json(
            {
                mensaje: 'Habitación registrada correctamente',
                datos: result.rows[0]
            },
            { status: 201 }
        )

    } catch (error) {
        console.error('Error al registrar habitación:', error)

        return NextResponse.json(
            { error: 'No se pudo registrar la habitación. Verificá que el número no esté repetido y que el estado exista.' },
            { status: 500 }
        )
    }
}
