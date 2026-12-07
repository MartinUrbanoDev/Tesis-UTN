import crypto from 'crypto'
import { cookies } from 'next/headers'

// Sesión del encargado (RN04 y RN07).
// La cookie "sesion" guarda: id del usuario . vencimiento . firma.
// La firma se hace con SESSION_SECRET: si alguien modifica o inventa la cookie, no es válida.

export const NOMBRE_COOKIE = 'sesion'
const DURACION_HORAS = 8

function firmar(texto: string): string {
    const secreto = process.env.SESSION_SECRET
    if (!secreto) throw new Error('Falta SESSION_SECRET en el .env')
    return crypto.createHmac('sha256', secreto).update(texto).digest('hex')
}

// Crea el valor de la cookie para un usuario
export function crearSesion(idUsuario: number): string {
    const vence = Date.now() + DURACION_HORAS * 60 * 60 * 1000
    const datos = `${idUsuario}.${vence}`
    return `${datos}.${firmar(datos)}`
}

// Devuelve el id del usuario si la cookie es válida y no venció; si no, null
export function verificarSesion(valor: string | undefined): number | null {
    if (!valor) return null

    const partes = valor.split('.')
    if (partes.length !== 3) return null

    const [id, vence, firma] = partes
    const esperada = firmar(`${id}.${vence}`)

    if (firma.length !== esperada.length) return null
    if (!crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return null
    if (Date.now() > Number(vence)) return null

    return Number(id)
}

// Lee la cookie del pedido actual y devuelve el id del encargado, o null si no hay sesión
export async function usuarioDeLaSesion(): Promise<number | null> {
    const almacen = await cookies()
    return verificarSesion(almacen.get(NOMBRE_COOKIE)?.value)
}

export const OPCIONES_COOKIE = {
    httpOnly: true,          // el navegador no la deja leer desde JavaScript
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: DURACION_HORAS * 60 * 60,
}