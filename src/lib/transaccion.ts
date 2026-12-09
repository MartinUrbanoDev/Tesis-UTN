import { NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { pool } from '@/lib/db';
import { usuarioDeLaSesion } from '@/lib/sesion';

// Error de regla de negocio: se responde con su mensaje y su código (400, 404, 409...)
export class ErrorNegocio extends Error {
  status: number;
  constructor(mensaje: string, status = 400) {
    super(mensaje);
    this.status = status;
  }
}

// Ejecuta todo en una sola transacción, con la fecha y hora de Argentina.
// Si algo falla (o se lanza un ErrorNegocio), no se guarda nada.
export async function enTransaccion<T>(trabajo: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL TIME ZONE 'America/Argentina/Buenos_Aires'");
    const resultado = await trabajo(client);
    await client.query('COMMIT');
    return resultado;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Exige sesión del encargado (RN04 y RN07); devuelve su id_usuario
export async function exigirSesion(): Promise<number> {
  const idUsuario = await usuarioDeLaSesion();
  if (!idUsuario) throw new ErrorNegocio('Iniciá sesión.', 401);
  return idUsuario;
}

// Convierte cualquier error en una respuesta JSON
export function responderError(error: unknown, mensajeGeneral: string) {
  if (error instanceof ErrorNegocio) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(mensajeGeneral, error);

  // Errores de la base de datos: se explica qué control rechazó el dato,
  // así en pantalla se ve la causa y no solo "No se pudo…".
  const pg = error as { code?: string; constraint?: string };
  if (pg?.code === '23514') {
    const pendienteSql = pg.constraint?.startsWith('cabecera_pago') || pg.constraint?.startsWith('reserva');
    return NextResponse.json(
      {
        error:
          `${mensajeGeneral} La base de datos rechazó el dato (control "${pg.constraint ?? 'CHECK'}").` +
          (pendienteSql ? ' Falta ejecutar en la base el archivo bd/correcciones_devolucion.sql.' : ''),
      },
      { status: 409 }
    );
  }
  if (pg?.code === '23503') {
    return NextResponse.json(
      { error: `${mensajeGeneral} Uno de los datos hace referencia a algo que no existe (control "${pg.constraint ?? 'FK'}").` },
      { status: 409 }
    );
  }
  return NextResponse.json({ error: mensajeGeneral }, { status: 500 });
}

// Lee el cuerpo JSON del pedido
export async function leerJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ErrorNegocio('Los datos enviados no son válidos.');
  }
}

// Valida un id de la URL
export function idValido(id: string, nombre: string): number {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorNegocio(`El id ${nombre} no es válido.`);
  return n;
}

// Fecha 'AAAA-MM-DD' válida
export function fechaValida(fecha: unknown, nombre: string): string {
  const texto = String(fecha ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(Date.parse(`${texto}T00:00:00Z`))) {
    throw new ErrorNegocio(`La ${nombre} no es válida.`);
  }
  return texto;
}
