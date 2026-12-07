import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import bcrypt from 'bcryptjs'
import { pool } from '@/lib/db'
import { crearSesion, NOMBRE_COOKIE, OPCIONES_COOKIE } from '@/lib/sesion'

// POST /api/login → inicia la sesión del encargado.
// RN07: único usuario operativo, el encargado (rol ENCARGADO).
// DER USUARIO: la contraseña nunca se guarda como texto, se compara contra password_hash.
export async function POST(request: Request) {
    try {
        const body = await request.json()
        const nombreUsuario = String(body.nombreUsuario ?? '').trim()
        const contrasena = String(body.contrasena ?? '')

        if (!nombreUsuario || !contrasena) {
            return NextResponse.json(
                { error: 'Completá el usuario y la contraseña.' },
                { status: 400 }
            )
        }

        const result = await pool.query(
            `SELECT id_usuario, password_hash, rol, activo
             FROM usuario
             WHERE nombre_usuario = $1`,
            [nombreUsuario]
        )

        const usuario = result.rows[0]

        // Usuario inexistente o contraseña incorrecta: mismo mensaje, para no revelar cuál falló
        const correcta = usuario ? await bcrypt.compare(contrasena, usuario.password_hash) : false
        if (!usuario || !correcta) {
            return NextResponse.json(
                { error: 'Usuario o contraseña incorrectos.' },
                { status: 401 }
            )
        }

        if (!usuario.activo) {
            return NextResponse.json(
                { error: 'El usuario está inactivo.' },
                { status: 403 }
            )
        }

        if (usuario.rol !== 'ENCARGADO') {
            return NextResponse.json(
                { error: 'Este usuario no puede operar el sistema.' },
                { status: 403 }
            )
        }

        const almacen = await cookies()
        almacen.set(NOMBRE_COOKIE, crearSesion(usuario.id_usuario), OPCIONES_COOKIE)

        return NextResponse.json({ mensaje: 'Sesión iniciada.' })

    } catch (error) {
        console.error('Error al iniciar sesión:', error)

        return NextResponse.json(
            { error: 'No se pudo iniciar sesión.' },
            { status: 500 }
        )
    }
}