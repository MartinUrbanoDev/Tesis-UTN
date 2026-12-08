import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { usuarioDeLaSesion } from '@/lib/sesion'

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
            `SELECT
                h.id_habitacion AS "id",
                h.tipo,
                h.numero,
                e.codigo AS "estado",
                h.ubicacion,
                h.camas_simples AS "camasSimples",
                h.camas_matrimoniales AS "camasMatrimoniales",
                h.cuchetas,
                h.plazas,
                h.precio_base AS "precioBase",
                h.fecha_hora_ultimo_cambio AS "fechaHoraUltimoCambio"
             FROM habitacion h
             INNER JOIN estado_habitacion e
                ON h.id_estado_habitacion = e.id_estado_habitacion
             WHERE h.id_habitacion = $1`,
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
// Las plazas no se mandan: las calcula la base (RN01).
export async function PUT(
    request: Request,
    { params }: Contexto
) {
    try {
        // Solo el encargado con sesión iniciada puede modificar (RN04 y RN07)
    if (!(await usuarioDeLaSesion())) {
        return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
    }
        const { id } = await params

        if (!idValido(id)) {
            return NextResponse.json(
                { error: 'El id de la habitación no es válido' },
                { status: 400 }
            )
        }

        const body = await request.json()

        const {
            tipo,
            numero,
            ubicacion,
            camasSimples,
            camasMatrimoniales,
            cuchetas,
            precioBase
        } = body

        const simples = Number(camasSimples ?? 0)
        const matrimoniales = Number(camasMatrimoniales ?? 0)
        const cuchetasNum = Number(cuchetas ?? 0)
        const esEnteroNoNegativo = (n: number) => Number.isInteger(n) && n >= 0

        // El precio es obligatorio y no puede ser negativo
        // (DER, HABITACION: precio_base DECIMAL(10,2) NOT NULL, CHECK (precio_base >= 0))
        if (precioBase == null || precioBase === '') {
            return NextResponse.json(
                { error: 'El precio es obligatorio' },
                { status: 400 }
            )
        }

        if (!Number.isFinite(Number(precioBase)) || Number(precioBase) < 0) {
            return NextResponse.json(
                { error: 'El precio no puede ser negativo' },
                { status: 400 }
            )
        }
        
        if (tipo == null || numero == null || !ubicacion) {
            return NextResponse.json(
                { error: 'Tipo, número y ubicación son obligatorios' },
                { status: 400 }
            )
        }

        if (
            !['HABITACION', 'DEPARTAMENTO'].includes(tipo) ||
            !Number.isInteger(Number(numero)) ||
            Number(numero) <= 0 ||
            !esEnteroNoNegativo(simples) ||
            !esEnteroNoNegativo(matrimoniales) ||
            !esEnteroNoNegativo(cuchetasNum) ||
            simples + matrimoniales + cuchetasNum === 0 ||
            (precioBase != null && (!Number.isFinite(Number(precioBase)) || Number(precioBase) < 0))
        ) {
            return NextResponse.json(
                { error: 'Los datos ingresados no son válidos' },
                { status: 400 }
            )
        }

        const result = await pool.query(
            `UPDATE habitacion
             SET tipo = $1,
                 numero = $2,
                 ubicacion = $3,
                 camas_simples = $4,
                 camas_matrimoniales = $5,
                 cuchetas = $6,
                 precio_base = $7
             WHERE id_habitacion = $8
             RETURNING id_habitacion AS "id"`,
            [
                tipo,
                Number(numero),
                ubicacion,
                simples,
                matrimoniales,
                cuchetasNum,
                precioBase == null ? null : Number(precioBase),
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
                { error: 'Ya existe una unidad de ese tipo con ese número' },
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