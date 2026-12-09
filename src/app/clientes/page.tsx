'use client';

import { useEffect, useState } from 'react';
import '../habitaciones/habitaciones.css';

// CLIENTE según el DER: dni VARCHAR(20) único, nombre y apellido VARCHAR(100),
// telefono VARCHAR(30), correo VARCHAR(254), es_afiliado.
interface Cliente {
  id: number;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
  correo: string | null;
  esAfiliado: boolean;
}

interface Campos {
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string;
  correo: string;
  esAfiliado: boolean;
}

const VACIO: Campos = { dni: '', nombre: '', apellido: '', telefono: '', correo: '', esAfiliado: false };

// Clientes: quien solicita la reserva (RN18). Se busca por DNI; si ya está registrado se muestran
// sus datos, y si no, se lo puede registrar antes de su primera reserva (RN09).
export default function ClientesPage() {
  const [dniBuscado, setDniBuscado] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [modo, setModo] = useState<'nada' | 'ver' | 'alta' | 'editar'>('nada');
  const [campos, setCampos] = useState<Campos>(VACIO);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Si se llega desde una reserva (/clientes?dni=...), se muestran directamente los datos del cliente.
  useEffect(() => {
    const dni = new URLSearchParams(window.location.search).get('dni');
    if (!dni) return;
    fetch(`/api/clientes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' })
      .then((respuesta) => (respuesta.ok ? respuesta.json() : null))
      .then((json) => {
        setDniBuscado(dni);
        if (json?.datos) {
          setCliente(json.datos);
          setModo('ver');
        }
      })
      .catch(() => setError('No se pudo conectar con el servidor.'));
  }, []);

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    setError(null);
    setCliente(null);

    const dni = dniBuscado.replace(/[.\s]/g, '').toUpperCase();
    if (!dni) {
      setError('Ingresá un DNI.');
      return;
    }

    setBuscando(true);
    try {
      const respuesta = await fetch(`/api/clientes?dni=${encodeURIComponent(dni)}`, { cache: 'no-store' });
      const json = await respuesta.json();
      if (respuesta.ok) {
        setCliente(json.datos);
        setModo('ver');
      } else if (respuesta.status === 404) {
        setCampos({ ...VACIO, dni });
        setModo('alta');
        setAviso('Ese DNI no está registrado. Completá los datos para darlo de alta.');
      } else {
        setError(json.error ?? 'No se pudo buscar.');
        setModo('nada');
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setBuscando(false);
    }
  }

  function editar() {
    if (!cliente) return;
    setCampos({
      dni: cliente.dni,
      nombre: cliente.nombre,
      apellido: cliente.apellido,
      telefono: cliente.telefono ?? '',
      correo: cliente.correo ?? '',
      esAfiliado: cliente.esAfiliado,
    });
    setAviso(null);
    setError(null);
    setModo('editar');
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!campos.dni.trim() || !campos.nombre.trim() || !campos.apellido.trim()) {
      setError('DNI, nombre y apellido son obligatorios.');
      return;
    }

    setGuardando(true);
    try {
      const esEdicion = modo === 'editar' && cliente;
      const respuesta = await fetch(esEdicion ? `/api/clientes/${cliente.id}` : '/api/clientes', {
        method: esEdicion ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campos),
      });
      const json = await respuesta.json();

      if (respuesta.ok) {
        setCliente(json.datos);
        setModo('ver');
        setAviso(esEdicion ? 'Datos actualizados.' : 'Cliente registrado correctamente.');
      } else if (respuesta.status === 409 && json.datos) {
        setCliente(json.datos);
        setModo('ver');
        setAviso('Ese DNI ya estaba registrado. Estos son sus datos.');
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
      <h1 className="titulo">Clientes</h1>
      <p className="subtitulo">Quien solicita la reserva. Buscá por DNI: si ya está registrado, se muestran sus datos.</p>

      <form className="formulario" onSubmit={buscar}>
        <div className="campos">
          <label>
            DNI
            <input value={dniBuscado} maxLength={20} onChange={(e) => setDniBuscado(e.target.value)} placeholder="Ej: 30123456" />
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

      {modo === 'ver' && cliente && (
        <div className="tarjeta-huesped">
          <div>
            <b>
              {cliente.apellido}, {cliente.nombre}
            </b>
            {cliente.esAfiliado && <span className="chip">Afiliado</span>}
            <div>
              <small>
                DNI: {cliente.dni} · Tel: {cliente.telefono ?? '-'} · Correo: {cliente.correo ?? '-'}
              </small>
            </div>
          </div>
          <div className="acciones">
            <a className="boton" href={`/reservas/nueva?cliente=${encodeURIComponent(cliente.dni)}`}>
              Nueva reserva
            </a>
            <button className="boton boton-secundario" onClick={editar}>
              Editar
            </button>
          </div>
        </div>
      )}

      {(modo === 'alta' || modo === 'editar') && (
        <form className="formulario" onSubmit={guardar}>
          <h2>{modo === 'alta' ? 'Nuevo cliente' : 'Editar cliente'}</h2>
          <div className="campos">
            <label>
              DNI
              <input value={campos.dni} maxLength={20} onChange={(e) => setCampos({ ...campos, dni: e.target.value })} />
            </label>
            <label>
              Nombre
              <input value={campos.nombre} maxLength={100} onChange={(e) => setCampos({ ...campos, nombre: e.target.value })} />
            </label>
            <label>
              Apellido
              <input value={campos.apellido} maxLength={100} onChange={(e) => setCampos({ ...campos, apellido: e.target.value })} />
            </label>
            <label>
              Teléfono (opcional)
              <input value={campos.telefono} maxLength={30} onChange={(e) => setCampos({ ...campos, telefono: e.target.value })} />
            </label>
            <label>
              Correo (opcional)
              <input type="email" value={campos.correo} maxLength={254} onChange={(e) => setCampos({ ...campos, correo: e.target.value })} />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={campos.esAfiliado}
                onChange={(e) => setCampos({ ...campos, esAfiliado: e.target.checked })}
              />
              Es afiliado
            </label>
          </div>
          <div className="acciones" style={{ marginTop: 14 }}>
            <button type="submit" className="boton" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="boton boton-secundario" onClick={() => setModo(cliente ? 'ver' : 'nada')}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
