// Formatos para mostrar en pantalla

// $ 18.000 / $ 5.400,50
export function pesos(monto: number | string | null | undefined): string {
  const n = Number(monto ?? 0);
  return `$${n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

// 'AAAA-MM-DD' → 'DD/MM/AAAA'
export function fecha(texto: string | null | undefined): string {
  if (!texto) return '-';
  const [a, m, d] = texto.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

// Fecha y hora (de un TIMESTAMPTZ) en hora local
export function fechaHora(texto: string | null | undefined): string {
  if (!texto) return '-';
  return new Date(texto).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Nombre de una habitación: "Habitación 101" / "Depto 5"
export function nombreUnidad(tipo: string, numero: number | string): string {
  return tipo === 'DEPARTAMENTO' ? `Depto ${numero}` : `Habitación ${numero}`;
}

// Fecha local 'AAAA-MM-DD'
export function fechaLocal(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
}
