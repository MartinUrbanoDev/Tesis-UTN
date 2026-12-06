'use client';

import { useState } from 'react';
import Link from 'next/link';
import '../habitaciones/habitaciones.css';

// HUESPED según el DER: dni VARCHAR(20), nombre y apellido VARCHAR(100), telefono VARCHAR(30) NULL
interface Huesped {
  id: number;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
}

// Consulta y edición de huéspedes.
// No hay alta acá: un huésped existe porque se alojó al menos una vez (DER, relación "Figura en"),
// así que se registra únicamente al hacer el check-in.
export default function HuespedesPage() {
  const [dniBuscado, setDniBuscado] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [huesped, setHuesped] = useState<Huesped | null>(null);
  const [noEncontrado, setNoEncontrado] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Campos del formulario de edición
  const [dni, setDni] = useState('');
  const [nombre, setNombre] = useState('');
  const [apellido, setApellido] = useState('');
  const [telefono, setTelefono] = useState('');
  const [guardando, setGuardando] = useState(false);

  // Busca el DNI en la base (RN17: los datos de cada huésped se guardan una sola vez)
  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    setError(null);
    setHuesped(null);
    setNoEncontrado(null);
    setEditando(false);

    const dniLimpio = dniBuscado.replace(/[.\s]/g, '').toUpperCase();
    if (!dniLimpio) {
      setError('Ingresá un DNI.');
      return;
    }

    setBuscando(true);
    try {
      const respuesta = await fetch(`/api/huespedes?dni=${encodeURIComponent(dniLimpio)}`, { cache: 'no-store' });
      const json = await respuesta.json();

      if (respuesta.ok) {
        setHuesped(json.datos);
      } else if (respuesta.status === 404) {
        setNoEncontrado(dniLimpio);
      } else {
        setError(json.error ?? 'No se pudo buscar.');
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setBuscando(false);
    }
  }

  function empezarEdicion() {
    if (!huesped) return;
    setDni(huesped.dni);
    setNombre(huesped.nombre);
    setApellido(huesped.apellido);
    setTelefono(huesped.telefono ?? '');
    setAviso(null);
    setError(null);
    setEditando(true);
  }

  // Guarda los cambios (PUT /api/huespedes/[id])
  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!huesped) return;
    setError(null);

    if (!dni.trim() || !nombre.trim() || !apellido.trim()) {
      setError('DNI, nombre y apellido son obligatorios.');
      return;
    }

    setGuardando(true);
    try {
      const respuesta = await fetch(`/api/huespedes/${huesped.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni, nombre, apellido, telefono }),
      });
      const json = await respuesta.json();

      if (respuesta.ok) {
        setHuesped(json.datos);
        setEditando(false);
        setAviso('Datos actualizados.');
      } else {
        setError(json.error ?? 'No se pudo guardar.');
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <main className="pagina">
      <h1 className="titulo">Huéspedes</h1>
      <p className="subtitulo">Consultá y actualizá los datos de un huésped por su DNI.</p>

      <form className="formulario" onSubmit={buscar}>
        <div className="campos">
          <label>
            DNI
            <input
              value={dniBuscado}
              maxLength={20}
              onChange={(e) => setDniBuscado(e.target.value)}
              placeholder="Ej: 30123456"
            />
          </label>
        </div>
        <div className="acciones" style={{ marginTop: 14 }}>
          <button type="submit" className="boton" disabled={buscando}>
            {buscando ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
      </form>

      {aviso && <p className="aviso">{aviso}</p>}
      {error && <p className="aviso">{error}</p>}

      {/* No existe: se registra en el check-in */}
      {noEncontrado && (
        <div className="formulario">
          <h2>No hay ningún huésped con ese DNI</h2>
          <p>Los huéspedes se registran al hacer el check-in.</p>
          <div className="acciones" style={{ marginTop: 14 }}>
            <Link href={`/ingreso?dni=${encodeURIComponent(noEncontrado)}`} className="boton">
              Ir a Registrar ingreso
            </Link>
          </div>
        </div>
      )}

      {/* Existe: se muestran sus datos */}
      {huesped && !editando && (
        <div className="tarjeta-huesped">
          <div>
            <b>
              {huesped.apellido}, {huesped.nombre}
            </b>
            <div>
              <small>
                DNI: {huesped.dni} · Tel: {huesped.telefono ?? '-'}
              </small>
            </div>
          </div>
          <button className="boton boton-secundario" onClick={empezarEdicion}>
            Editar
          </button>
        </div>
      )}

      {/* Edición */}
      {huesped && editando && (
        <form className="formulario" onSubmit={guardar}>
          <h2>Editar huésped</h2>
          <div className="campos">
            <label>
              DNI
              <input value={dni} maxLength={20} onChange={(e) => setDni(e.target.value)} />
            </label>
            <label>
              Nombre
              <input value={nombre} maxLength={100} onChange={(e) => setNombre(e.target.value)} />
            </label>
            <label>
              Apellido
              <input value={apellido} maxLength={100} onChange={(e) => setApellido(e.target.value)} />
            </label>
            <label>
              Teléfono (opcional)
              <input value={telefono} maxLength={30} onChange={(e) => setTelefono(e.target.value)} />
            </label>
          </div>
          <div className="acciones" style={{ marginTop: 14 }}>
            <button type="submit" className="boton" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="boton boton-secundario" onClick={() => setEditando(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
