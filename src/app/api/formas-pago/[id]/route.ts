import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { ErrorNegocio, exigirSesion, idValido, leerJson, responderError } from '@/lib/transaccion';

type Contexto = { params: Promise<{ id: string }> };

// PUT /api/formas-pago/[id] → modifica el nombre, la descripción o si está activa (RN12)
export async function PUT(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la forma de pago');
    const body = await leerJson<{ nombre?: string; descripcion?: string; activo?: boolean }>(request);
    const nombre = String(body.nombre ?? '').trim();
    const descripcion = String(body.descripcion ?? '').trim();
    if (!nombre) throw new ErrorNegocio('El nombre es obligatorio.');
    if (nombre.length > 50 || descripcion.length > 200) throw new ErrorNegocio('Alguno de los datos es demasiado largo.');

    // No se repite el nombre aunque cambien mayúsculas, minúsculas o espacios
    const repetida = await pool.query(
      `SELECT 1 FROM forma_pago WHERE LOWER(TRIM(nombre)) = LOWER($1) AND id_forma_pago <> $2`,
      [nombre, id]
    );
    if (repetida.rows.length > 0) throw new ErrorNegocio('Ya existe una forma de pago con ese nombre.', 409);

    const res = await pool.query(
      `UPDATE forma_pago SET nombre = $1, descripcion = $2, activo = $3
       WHERE id_forma_pago = $4
       RETURNING id_forma_pago AS "id", nombre, descripcion, activo`,
      [nombre, descripcion || null, body.activo !== false, id]
    );
    if (res.rows.length === 0) throw new ErrorNegocio('Forma de pago no encontrada.', 404);
    return NextResponse.json({ mensaje: 'Forma de pago actualizada.', datos: res.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'Ya existe una forma de pago con ese nombre.' }, { status: 409 });
    }
    return responderError(error, 'No se pudo actualizar la forma de pago.');
  }
}
