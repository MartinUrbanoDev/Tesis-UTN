// Tipos de una habitación tal como llega de la API (GET /api/habitaciones)

export type EstadoHabitacion = 'LIBRE' | 'OCUPADA' | 'EN_LIMPIEZA' | 'CLAUSURADA';


export interface Habitacion {
  id: number;
  tipo: 'HABITACION' | 'DEPARTAMENTO';
  numero: number;
  estado: EstadoHabitacion;
  ubicacion: string;               // texto: "Planta baja"
  camasSimples: number;            // una cantidad
  camasMatrimoniales: number;      // una cantidad
  cuchetas: number;                // una cantidad
  precioBase: number | null;       // un número, o vacío
  fechaHoraUltimoCambio: string;   // la fecha escrita como texto
  minutosEnEstado: number;         // minutos desde el último cambio (lo calcula la base)
  
}
