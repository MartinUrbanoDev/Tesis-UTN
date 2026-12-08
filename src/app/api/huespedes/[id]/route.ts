import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { usuarioDeLaSesion } from '@/lib/sesion';

type Contexto = {
  params: Promise<{ id: string }>;
};

// PUT: modificar los datos de un huésped (RN17: se guardan una sola vez y se actualizan acá).
// HUESPED según el DER: dni VARCHAR(20) único, nombre y apellido VARCHAR(100), telefono VARCHAR(30) NULL.
// No hay DELETE: el huésped queda en el historial de estadías.
export async function PUT(request: NextRequest, { params }: Contexto) {
  try {
    // Solo el encargado con sesión iniciada puede modificar (RN04 y RN07)
    if (!(await usuarioDeLaSesion())) {
      return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
    }

    const { id } = await params;

    // Validar que el id sea un número entero positivo
    if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
      return NextResponse.json(
        { error: 'El id del huésped no es válido.' },
        { status: 400 }
      );
    }

    const body = await request.json();

    const dni = String(body.dni ?? '').replace(/[.\s]/g, '').toUpperCase();
    const nombre = String(body.nombre ?? '').trim();
    const apellido = String(body.apellido ?? '').trim();
    const telefono = String(body.telefono ?? '').trim();

    // Campos obligatorios
    if (!dni || !nombre || !apellido) {
      return NextResponse.json(
        { error: 'DNI, nombre y apellido son obligatorios.' },
        { status: 400 }
      );
    }

    // Largos según el DER
    if (dni.length > 20 || nombre.length > 100 || apellido.length > 100 || telefono.length > 30) {
      return NextResponse.json(
        { error: 'Alguno de los datos es demasiado largo.' },
        { status: 400 }
      );
    }

    const result = await pool.query(
      `UPDATE huesped
       SET dni = $1, nombre = $2, apellido = $3, telefono = $4
       WHERE id_huesped = $5
       RETURNING id_huesped AS "id", dni, nombre, apellido, telefono`,
      [dni, nombre, apellido, telefono || null, id]
    );

    if (result.rows.length === 0) {
      return NextResponse.json(
        { error: 'No se encontró el huésped.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      mensaje: 'Datos del huésped actualizados.',
      datos: result.rows[0]
    });

  } catch (error) {
    console.error('Error al modificar huésped:', error);

    // DNI repetido: ya pertenece a otro huésped
    if ((error as { code?: string }).code === '23505') {
      return NextResponse.json(
        { error: 'Ese DNI ya pertenece a otro huésped.' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: 'No se pudieron actualizar los datos.' },
      { status: 500 }
    );
  }
}