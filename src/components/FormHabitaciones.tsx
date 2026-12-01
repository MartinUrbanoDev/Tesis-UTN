'use client';

import { useState } from 'react';
import { Habitacion } from '@/data/habitaciones';

// Formulario para dar de alta (POST) o modificar (PUT) una habitación.
// Si recibe "habitacion", es edición; si no, es alta.
// Las plazas las calcula la base (RN01) y el estado no se toca acá.
export default function FormHabitacion({
  habitacion,
  onGuardada,
  onCancelar,
}: {
  habitacion?: Habitacion;
  onGuardada: (mensaje: string) => void;
  onCancelar: () => void;
}) {
  const esEdicion = habitacion !== undefined;

  const [tipo, setTipo] = useState<'HABITACION' | 'DEPARTAMENTO'>(habitacion?.tipo ?? 'HABITACION');
  const [numero, setNumero] = useState(habitacion ? String(habitacion.numero) : '');
  const [ubicacion, setUbicacion] = useState(habitacion?.ubicacion ?? 'Planta baja');
  const [camasSimples, setCamasSimples] = useState(habitacion?.camasSimples ?? 0);
  const [camasMatrimoniales, setCamasMatrimoniales] = useState(habitacion?.camasMatrimoniales ?? 0);
  const [cuchetas, setCuchetas] = useState(habitacion?.cuchetas ?? 0);
  const [precio, setPrecio] = useState(habitacion?.precioBase != null ? String(habitacion.precioBase) : '');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const plazas = camasSimples + camasMatrimoniales * 2 + cuchetas * 2;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!numero || Number(numero) <= 0) {
      setError('Ingresá un número válido.');
      return;
    }
    if (camasSimples + camasMatrimoniales + cuchetas === 0) {
      setError('La unidad tiene que tener al menos una cama.');
      return;
    }
    if (precio === '' || Number(precio) < 0) {
      setError('El precio es obligatorio.');
      return;
    }

    setGuardando(true);
    try {
      const url = esEdicion ? `/api/habitaciones/${habitacion.id}` : '/api/habitaciones';
      const respuesta = await fetch(url, {
        method: esEdicion ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo,
          numero: Number(numero),
          ubicacion,
          camasSimples,
          camasMatrimoniales,
          cuchetas,
          precioBase: Number(precio),
        }),
      });
      const json = await respuesta.json();

      if (!respuesta.ok) {
        setError(json.error ?? 'No se pudo guardar.');
        return;
      }

      const nombre = tipo === 'DEPARTAMENTO' ? `Depto ${numero}` : `Habitación ${numero}`;
      onGuardada(esEdicion ? `${nombre} modificada correctamente.` : `${nombre} registrada correctamente.`);
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h2>{esEdicion ? 'Editar habitación' : 'Nueva habitación'}</h2>

      <div className="campos">
        <label>
          Tipo
          <select
            value={tipo}
            onChange={(e) => {
              const nuevo = e.target.value as 'HABITACION' | 'DEPARTAMENTO';
              setTipo(nuevo);
              setUbicacion(nuevo === 'DEPARTAMENTO' ? 'Departamento' : 'Planta baja');
            }}
          >
            <option value="HABITACION">Habitación</option>
            <option value="DEPARTAMENTO">Departamento</option>
          </select>
        </label>

        <label>
          Número
          <input type="number" min={1} value={numero} onChange={(e) => setNumero(e.target.value)} />
        </label>

        <label>
          Ubicación
          <select value={ubicacion} onChange={(e) => setUbicacion(e.target.value)}>
            {tipo === 'DEPARTAMENTO' ? (
              <option value="Departamento">Departamento</option>
            ) : (
              <>
                <option value="Planta baja">Planta baja</option>
                <option value="Planta alta">Planta alta</option>
                <option value="Planta alta c/b">Planta alta c/b</option>
              </>
            )}
          </select>
        </label>

        <label>
          Camas simples
          <input type="number" min={0} value={camasSimples} onChange={(e) => setCamasSimples(Number(e.target.value))} />
        </label>

        <label>
          Camas matrimoniales
          <input
            type="number"
            min={0}
            value={camasMatrimoniales}
            onChange={(e) => setCamasMatrimoniales(Number(e.target.value))}
          />
        </label>

        <label>
          Cuchetas
          <input type="number" min={0} value={cuchetas} onChange={(e) => setCuchetas(Number(e.target.value))} />
        </label>

        <label>
          Precio por noche ($)
          <input type="number" min={0} value={precio} onChange={(e) => setPrecio(e.target.value)} />
        </label>
      </div>

      <p className="capacidad">
        Capacidad: <b>{plazas} {plazas === 1 ? 'persona' : 'personas'}</b>
      </p>

      {error && <p className="aviso">{error}</p>}

      <div className="acciones">
        <button type="submit" className="boton" disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="boton boton-secundario" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}