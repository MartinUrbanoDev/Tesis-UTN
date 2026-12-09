import { ErrorNegocio } from '@/lib/transaccion';

// CLIENTE según el DER: dni VARCHAR(20) único, nombre y apellido VARCHAR(100),
// telefono VARCHAR(30) NULL, correo VARCHAR(254) NULL, es_afiliado BOOLEAN DEFAULT FALSE.

export const COLUMNAS_CLIENTE = `
  id_cliente AS "id",
  dni,
  nombre,
  apellido,
  telefono,
  correo,
  es_afiliado AS "esAfiliado"
`;

export function limpiarDni(dni: unknown): string {
  return String(dni ?? '').replace(/[.\s]/g, '').toUpperCase();
}

// Valida y normaliza los datos de un cliente (largos del DER)
export function datosCliente(body: Record<string, unknown>) {
  const dni = limpiarDni(body.dni);
  const nombre = String(body.nombre ?? '').trim();
  const apellido = String(body.apellido ?? '').trim();
  const telefono = String(body.telefono ?? '').trim();
  const correo = String(body.correo ?? '').trim().toLowerCase();
  const esAfiliado = body.esAfiliado === true;

  if (!dni || !nombre || !apellido) {
    throw new ErrorNegocio('DNI, nombre y apellido son obligatorios.');
  }
  if (dni.length > 20 || nombre.length > 100 || apellido.length > 100 || telefono.length > 30 || correo.length > 254) {
    throw new ErrorNegocio('Alguno de los datos es demasiado largo.');
  }
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    throw new ErrorNegocio('El correo no es válido.');
  }

  return { dni, nombre, apellido, telefono: telefono || null, correo: correo || null, esAfiliado };
}

