// Reglas de cambio de estado de las habitaciones (sección 3.5 y RN05)

export type EstadoHabitacion = 'LIBRE' | 'OCUPADA' | 'EN_LIMPIEZA' | 'CLAUSURADA';

// A qué estados se puede pasar desde cada estado
export const TRANSICIONES: Record<EstadoHabitacion, EstadoHabitacion[]> = {
  LIBRE: ['OCUPADA', 'CLAUSURADA'],
  OCUPADA: ['EN_LIMPIEZA'],
  EN_LIMPIEZA: ['LIBRE', 'CLAUSURADA'],
  CLAUSURADA: ['EN_LIMPIEZA'],
};

// La limpieza dura 1 hora (RN05)
export const MINUTOS_LIMPIEZA = 60;

// Devuelve null si el cambio se puede hacer, o el mensaje de error si no.
// minutosEnEstado = cuántos minutos pasaron desde el último cambio de estado.
export function validarCambio(
  estadoActual: EstadoHabitacion,
  destino: EstadoHabitacion,
  minutosEnEstado: number
): string | null {
  if (!TRANSICIONES[estadoActual]?.includes(destino)) {
    return 'Ese cambio de estado no está permitido.';
  }

  if (estadoActual === 'EN_LIMPIEZA' && destino === 'LIBRE') {
    const faltan = Math.ceil(MINUTOS_LIMPIEZA - minutosEnEstado);
    if (faltan > 0) {
      return `La habitación todavía no está disponible: faltan ${faltan} min de limpieza.`;
    }
  }

  return null;
}

// Sección 3.5: corrección de un cambio registrado por error.
// Solo dentro de los 15 minutos siguientes al último cambio, y solo hacia un estado que,
// según la tabla de transiciones, puede pasar al estado actual (así no se saltea la limpieza).
export const MINUTOS_CORRECCION = 15;

export function estadosParaCorregir(estadoActual: EstadoHabitacion): EstadoHabitacion[] {
  return (Object.keys(TRANSICIONES) as EstadoHabitacion[]).filter((origen) =>
    TRANSICIONES[origen].includes(estadoActual)
  );
}
