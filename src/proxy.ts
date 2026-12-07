import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

// Solo el encargado con sesión iniciada puede usar el sistema (RN04 y RN07).
// Si no hay sesión, cualquier pantalla redirige al login.
// La API controla la sesión por su cuenta, así nadie la usa salteando las pantallas.
export function proxy(request: NextRequest) {
  const tieneSesion = request.cookies.has('sesion')
  const enLogin = request.nextUrl.pathname === '/login'

  if (!tieneSesion && !enLogin) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (tieneSesion && enLogin) {
    return NextResponse.redirect(new URL('/', request.url))
  }

  return NextResponse.next()
}

// Se aplica a todas las páginas, menos la API y los archivos internos de Next
export const config = {
    matcher: ['/((?!api|_next|__nextjs|favicon.ico|.*\\..*).*)'],
}