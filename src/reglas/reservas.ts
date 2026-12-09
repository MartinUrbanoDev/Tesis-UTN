// Reglas de reservas, pagos y cancelaciones (sección 3.2, RN09 a RN13, RN19 a RN27).
// Este archivo se usa en el front y en el back, así las dos partes calculan igual.

export type EstadoReserva = 'PENDIENTE' | 'CONFIRMADA' | 'CANCELADA' | 'CONCRETADA' | 'NO_PRESENTADO';
export type Canal = 'WHATSAPP' | 'LLAMADA' | 'CORREO' | 'PRESENCIAL';
export type ConceptoPago = 'SEÑA' | 'SALDO' | 'DEVOLUCION';
// RN12: el estado del pago describe solo esa operación (no lo que lleva pagado la reserva)
export type EstadoPago = 'PENDIENTE' | 'CONFIRMADO' | 'ANULADO';

// DER RESERVA: CHECK (canal IN ('WHATSAPP','LLAMADA','CORREO','PRESENCIAL'))
export const CANALES: Record<Canal, string> = {
  WHATSAPP: 'WhatsApp',
  LLAMADA: 'Llamada',
  CORREO: 'Correo',
  PRESENCIAL: 'Presencial',
};

export const ETIQUETAS_RESERVA: Record<EstadoReserva, string> = {
  PENDIENTE: 'Pendiente',
  CONFIRMADA: 'Confirmada',
  CANCELADA: 'Cancelada',
  CONCRETADA: 'Concretada',
  NO_PRESENTADO: 'No presentado',
};

export const ETIQUETAS_PAGO: Record<EstadoPago, string> = {
  PENDIENTE: 'Pendiente',
  CONFIRMADO: 'Confirmado',
  ANULADO: 'Anulado',
};

// RN13: la seña equivale al 30 % del total de la reserva
export const PORCENTAJE_SENA = 30;

// RN25: una reserva PENDIENTE bloquea sus habitaciones durante 48 horas desde su creación
export const HORAS_VIGENCIA_PENDIENTE = 48;

// RN27: política de cancelación (supuesto académico).
// Con 10 días o más de anticipación a la fecha de entrada se devuelve el 100 % de la seña;
// con menos de 10 días, la hostería retiene el 100 % de la seña.
// Cada tramo dice: si se cancela con al menos "diasAnticipacion" días, se devuelve "porcentajeDevolucion" %.
export const DIAS_CANCELACION_SIN_CARGO = 10;
export const POLITICA_CANCELACION: { diasAnticipacion: number; porcentajeDevolucion: number }[] = [
  { diasAnticipacion: DIAS_CANCELACION_SIN_CARGO, porcentajeDevolucion: 100 },
  { diasAnticipacion: 0, porcentajeDevolucion: 0 },
];

// Redondea a 2 decimales (DER: DECIMAL(10,2))
export function redondear(monto: number): number {
  return Math.round(monto * 100) / 100;
}

// Cantidad de noches entre dos fechas 'AAAA-MM-DD' (la salida es a las 10:00, RN26)
export function noches(entrada: string, salida: string): number {
  const ms = Date.parse(`${salida}T00:00:00Z`) - Date.parse(`${entrada}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

// Total de la reserva: precio por noche × cantidad de noches de cada detalle (RN12)
export function totalReserva(entrada: string, salida: string, detalles: { precioNoche: number }[]): number {
  const n = noches(entrada, salida);
  return redondear(detalles.reduce((suma, d) => suma + Number(d.precioNoche) * n, 0));
}

// Seña: 30 % del total (RN13)
export function montoSena(total: number): number {
  return redondear((total * PORCENTAJE_SENA) / 100);
}

// RN27: cuánto de la seña se devuelve y cuánto se retiene. La suma de los dos es igual a la seña pagada.
export function calcularDevolucion(senaPagada: number, diasAnticipacion: number) {
  const tramo = POLITICA_CANCELACION.find((t) => diasAnticipacion >= t.diasAnticipacion);
  const porcentaje = tramo ? tramo.porcentajeDevolucion : 0;
  const devuelto = redondear((senaPagada * porcentaje) / 100);
  return { porcentaje, devuelto, retenido: redondear(senaPagada - devuelto) };
}

// RN12: el número de comprobante se registra en transferencias y tarjetas; queda vacío en efectivo
export function esEfectivo(nombreFormaPago: string): boolean {
  return nombreFormaPago
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase()
    .startsWith('EFECTIVO');
}

// RN12: situación de pago de la reserva. No se guarda: se calcula con el saldo acumulado
// (detalles SEÑA y SALDO de los pagos CONFIRMADOS).
export type SituacionPago = 'SIN_PAGOS' | 'SENA_PAGADA' | 'PAGO_PARCIAL' | 'PAGADA';

export const ETIQUETAS_SITUACION_PAGO: Record<SituacionPago, string> = {
  SIN_PAGOS: 'Sin pagos',
  SENA_PAGADA: 'Seña pagada',
  PAGO_PARCIAL: 'Pago parcial',
  PAGADA: 'Pagada',
};

export function situacionPago(total: number, senaPagada: number, saldoPagado: number): SituacionPago {
  const abonado = redondear(senaPagada + saldoPagado);
  if (abonado <= 0) return 'SIN_PAGOS';
  if (abonado >= total) return 'PAGADA';
  if (saldoPagado > 0) return 'PAGO_PARCIAL';
  return 'SENA_PAGADA';
}

// RN25: aviso cuando se intenta confirmar una reserva pendiente que ya venció
export const AVISO_RESERVA_VENCIDA =
  'La reserva venció: no se puede confirmar. Pasaron las 48 horas sin pagar la seña; hay que cancelarla y, si el cliente quiere, registrar una reserva nueva.';
