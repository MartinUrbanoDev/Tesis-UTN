import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export async function GET() {
  try {
    const result = await pool.query(
      "SELECT * FROM estado_habitacion"
    );

    return NextResponse.json({
      mensaje: "Consulta ejecutada correctamente",
      datos: result.rows,
    });

  } catch (error) {
    console.error("Error en la consulta:", error);

    return NextResponse.json(
      {
        error: "No se pudo ejecutar la consulta",
        detalle:
          error instanceof Error
            ? error.message
            : "Error desconocido",
      },
      { status: 500 }
    );
  }
}



