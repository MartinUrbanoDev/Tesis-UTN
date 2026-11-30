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
  
}


export const habitaciones: Habitacion[] = [
    {
    id: 1,
    tipo: 'HABITACION',
    numero: 1,
    estado: 'OCUPADA',
    ubicacion: 'Planta baja',
    camasSimples: 3,
    camasMatrimoniales: 0,
    cuchetas: 0,
    precioBase: null,
    fechaHoraUltimoCambio: '2026-11-29T10:00:00',
  },

  {
    id: 2,
    tipo: 'HABITACION',
    numero: 2,
    estado: 'LIBRE',
    ubicacion: 'Planta baja',
    camasSimples: 1,
    camasMatrimoniales: 1,
    cuchetas: 0,
    precioBase: null,
    fechaHoraUltimoCambio: '2026-11-29T09:00:00',
  },

  {
    id: 9,
    tipo: 'HABITACION',
    numero: 101,
    estado: 'EN_LIMPIEZA',
    ubicacion: 'Planta alta',
    camasSimples: 2,
    camasMatrimoniales: 0,
    cuchetas: 1,
    precioBase: null,
    fechaHoraUltimoCambio: '2026-11-29T20:35:00',
  },
  // ----- Departamento 5 -----
  {
    id: 25,
    tipo: 'DEPARTAMENTO',
    numero: 5,
    estado: 'CLAUSURADA',
    ubicacion: 'Departamento',
    camasSimples: 3,
    camasMatrimoniales: 1,
    cuchetas: 0,
    precioBase: null,
    fechaHoraUltimoCambio: '2026-11-28T15:00:00',
  },

];

