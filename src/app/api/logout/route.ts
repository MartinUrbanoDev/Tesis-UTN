import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { NOMBRE_COOKIE } from '@/lib/sesion'

// POST /api/logout → cierra la sesión del encargado
export async function POST() {
    const almacen = await cookies()
    almacen.delete(NOMBRE_COOKIE)

    return NextResponse.json({ mensaje: 'Sesión cerrada.' })
}