import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';

// GET: consultar un huésped por DNI.
// Los datos de cada huésped se guardan una sola vez: el DNI es único (RN17).
// No hay POST: el huésped se registra al hacer el check-in (DER, relación "Figura en").
export async function GET(request: NextRequest) {
  try {
    // Obtener DNI enviado desde el frontend
    const dni = request.nextUrl.searchParams.get('dni');

    // Validar que se haya ingresado un DNI
    if (!dni || !dni.trim()) {
      return NextResponse.json(
        { error: 'Ingresá un DNI.' },
        { status: 400 }
      );
    }

    // Limpiar DNI (sin puntos ni espacios, como texto)
    const dniLimpio = dni.replace(/[.\s]/g, '').toUpperCase();

    // Consultar la tabla HUESPED
    const result = await pool.query(
      `SELECT
          id_huesped AS "id",
          dni,
          nombre,
          apellido,
          telefono
       FROM huesped
       WHERE dni = $1`,
      [dniLimpio]
    );

    // Comprobar si el huésped existe
    if (result.rows.length === 0) {
      return NextResponse.json(
        { error: 'No se encontró ningún huésped con ese DNI.' },
        { status: 404 }
      );
    }

    // Devolver los datos en el formato que espera el frontend
    return NextResponse.json({
      datos: result.rows[0]
    });

  } catch (error) {
    console.error('Error al consultar huésped:', error);

    return NextResponse.json(
      { error: 'No se pudo consultar el huésped.' },
      { status: 500 }
    );
  }
}