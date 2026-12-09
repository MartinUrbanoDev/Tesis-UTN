import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { ErrorNegocio, exigirSesion, leerJson, responderError } from '@/lib/transaccion';

// FORMA_PAGO según el DER: nombre VARCHAR(50) único, descripcion VARCHAR(200) NULL, activo BOOLEAN DEFAULT TRUE.
// RN12: es un catálogo; las formas que se dejan de aceptar se marcan como inactivas y no se usan en pagos nuevos.
// No hay DELETE: se conservan los pagos que ya la usaron.

const COLUMNAS = `id_forma_pago AS "id", nombre, descripcion, activo`;

// GET /api/formas-pago[?activas=1]
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
    const soloActivas = request.nextUrl.searchParams.get('activas') === '1';
    const res = await pool.query(
      `SELECT ${COLUMNAS} FROM forma_pago ${soloActivas ? 'WHERE activo' : ''} ORDER BY nombre`
    );
    return NextResponse.json({ datos: res.rows });
  } catch (error) {
    return responderError(error, 'No se pudieron obtener las formas de pago.');
  }
}

// POST /api/formas-pago → agrega una forma de pago al catálogo
export async function POST(request: Request) {
  try {
    await exigirSesion();
    const body = await leerJson<{ nombre?: string; descripcion?: string }>(request);
    const nombre = String(body.nombre ?? '').trim();
    const descripcion = String(body.descripcion ?? '').trim();
    if (!nombre) throw new ErrorNegocio('El nombre es obligatorio.');
    if (nombre.length > 50 || descripcion.length > 200) throw new ErrorNegocio('Alguno de los datos es demasiado largo.');

    // No se repite el nombre aunque cambien mayúsculas, minúsculas o espacios ("transferencia" = "Transferencia")
    const repetida = await pool.query(
      `SELECT 1 FROM forma_pago WHERE LOWER(TRIM(nombre)) = LOWER($1)`,
      [nombre]
    );
    if (repetida.rows.length > 0) throw new ErrorNegocio('Ya existe una forma de pago con ese nombre.', 409);

    const res = await pool.query(
      `INSERT INTO forma_pago (nombre, descripcion) VALUES ($1, $2) RETURNING ${COLUMNAS}`,
      [nombre, descripcion || null]
    );
    return NextResponse.json({ mensaje: 'Forma de pago agregada.', datos: res.rows[0] }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'Ya existe una forma de pago con ese nombre.' }, { status: 409 });
    }
    return responderError(error, 'No se pudo agregar la forma de pago.');
  }
}
