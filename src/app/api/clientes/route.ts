import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { ErrorNegocio, exigirSesion, leerJson, responderError } from '@/lib/transaccion';
import { COLUMNAS_CLIENTE, datosCliente, limpiarDni } from '@/lib/clientes';

// CLIENTE según el DER: dni VARCHAR(20) único, nombre y apellido VARCHAR(100),
// telefono VARCHAR(30) NULL, correo VARCHAR(254) NULL, es_afiliado BOOLEAN DEFAULT FALSE.
// RN09: a un cliente se lo puede registrar antes de que haga su primera reserva.
// RN18: el cliente es quien solicita la reserva; puede ser o no uno de los huéspedes.
// No hay DELETE: el cliente queda asociado a sus reservas.

// GET /api/clientes?dni=...  → busca un cliente por DNI
// GET /api/clientes          → lista todos
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
    const dniBuscado = request.nextUrl.searchParams.get('dni');

    if (dniBuscado !== null) {
      const dni = limpiarDni(dniBuscado);
      if (!dni) throw new ErrorNegocio('Ingresá un DNI.');

      const result = await pool.query(`SELECT ${COLUMNAS_CLIENTE} FROM cliente WHERE dni = $1`, [dni]);
      if (result.rows.length === 0) {
        throw new ErrorNegocio('No hay ningún cliente con ese DNI.', 404);
      }
      return NextResponse.json({ datos: result.rows[0] });
    }

    const result = await pool.query(`SELECT ${COLUMNAS_CLIENTE} FROM cliente ORDER BY apellido, nombre`);
    return NextResponse.json({ datos: result.rows });
  } catch (error) {
    return responderError(error, 'No se pudieron obtener los clientes.');
  }
}

// POST /api/clientes → registra un cliente (RN09)
export async function POST(request: Request) {
  let dni = '';
  try {
    await exigirSesion();
    const datos = datosCliente(await leerJson<Record<string, unknown>>(request));
    dni = datos.dni;

    const result = await pool.query(
      `INSERT INTO cliente (dni, nombre, apellido, telefono, correo, es_afiliado)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${COLUMNAS_CLIENTE}`,
      [datos.dni, datos.nombre, datos.apellido, datos.telefono, datos.correo, datos.esAfiliado]
    );

    return NextResponse.json({ mensaje: 'Cliente registrado correctamente.', datos: result.rows[0] }, { status: 201 });
  } catch (error) {
    // DNI repetido: no se duplica, se devuelven los datos que ya estaban
    if ((error as { code?: string }).code === '23505') {
      const existente = await pool.query(`SELECT ${COLUMNAS_CLIENTE} FROM cliente WHERE dni = $1`, [dni]);
      return NextResponse.json(
        { error: 'Ya existe un cliente con ese DNI.', datos: existente.rows[0] ?? null },
        { status: 409 }
      );
    }
    return responderError(error, 'No se pudo registrar el cliente.');
  }
}
