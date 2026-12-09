import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { ErrorNegocio, exigirSesion, idValido, leerJson, responderError } from '@/lib/transaccion';
import { COLUMNAS_CLIENTE, datosCliente } from '@/lib/clientes';

type Contexto = { params: Promise<{ id: string }> };

// GET /api/clientes/[id] → datos de un cliente
export async function GET(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'del cliente');
    const result = await pool.query(`SELECT ${COLUMNAS_CLIENTE} FROM cliente WHERE id_cliente = $1`, [id]);
    if (result.rows.length === 0) throw new ErrorNegocio('Cliente no encontrado.', 404);
    return NextResponse.json({ datos: result.rows[0] });
  } catch (error) {
    return responderError(error, 'No se pudo obtener el cliente.');
  }
}

// PUT /api/clientes/[id] → modifica los datos de un cliente
export async function PUT(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'del cliente');
    const datos = datosCliente(await leerJson<Record<string, unknown>>(request));

    const result = await pool.query(
      `UPDATE cliente
       SET dni = $1, nombre = $2, apellido = $3, telefono = $4, correo = $5, es_afiliado = $6
       WHERE id_cliente = $7
       RETURNING ${COLUMNAS_CLIENTE}`,
      [datos.dni, datos.nombre, datos.apellido, datos.telefono, datos.correo, datos.esAfiliado, id]
    );
    if (result.rows.length === 0) throw new ErrorNegocio('Cliente no encontrado.', 404);

    return NextResponse.json({ mensaje: 'Datos del cliente actualizados.', datos: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json({ error: 'Ese DNI ya pertenece a otro cliente.' }, { status: 409 });
    }
    return responderError(error, 'No se pudieron actualizar los datos.');
  }
}
