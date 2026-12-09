import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { usuarioDeLaSesion } from '@/lib/sesion'

// GET: Obtener todas las habitaciones.
// Los nombres van con "comillas" para que lleguen igual que en el front (camasSimples, estado, etc.)
export async function GET() {
    try {
        const result = await pool.query(`
            SELECT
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
                h.fecha_hora_ultimo_cambio AS "fechaHoraUltimoCambio",
                -- Minutos en el estado actual, calculados por la base (RN05: la limpieza dura 60 min).
                -- Así no depende de la zona horaria del navegador.
                EXTRACT(EPOCH FROM (now() - h.fecha_hora_ultimo_cambio))::float8 / 60 AS "minutosEnEstado"
            FROM habitacion h
            INNER JOIN estado_habitacion e
                ON h.id_estado_habitacion = e.id_estado_habitacion
            ORDER BY h.tipo DESC, h.numero ASC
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

// POST: Registrar una habitación o departamento.
// Toda unidad nueva arranca en estado LIBRE. Las plazas las calcula la base (RN01).
export async function POST(request: Request) {
    try {
        // Solo el encargado con sesión iniciada puede dar de alta (RN04 y RN07)
    if (!(await usuarioDeLaSesion())) {
        return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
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

        // Validar campos obligatorios
        if (tipo == null || numero == null || !ubicacion) {
            return NextResponse.json(
                { error: 'Tipo, número y ubicación son obligatorios' },
                { status: 400 }
            )
        }
  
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
        // Validar datos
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
            `INSERT INTO habitacion
                (tipo, numero, ubicacion, camas_simples, camas_matrimoniales, cuchetas,
                 precio_base, id_estado_habitacion, fecha_hora_ultimo_cambio)
             VALUES ($1, $2, $3, $4, $5, $6, $7,
                 (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = 'LIBRE'),
                 now())
             RETURNING id_habitacion AS "id"`,
            [
                tipo,
                Number(numero),
                ubicacion,
                simples,
                matrimoniales,
                cuchetasNum,
                precioBase == null ? null : Number(precioBase)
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

        if ((error as { code?: string }).code === '23505') {
            return NextResponse.json(
                { error: 'Ya existe una unidad de ese tipo con ese número' },
                { status: 409 }
            )
        }

               return NextResponse.json(
            { error: 'No se pudo registrar la habitación' },
        )
    }
}
