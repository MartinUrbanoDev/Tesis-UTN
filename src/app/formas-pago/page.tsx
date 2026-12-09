'use client';

import { useCallback, useEffect, useState } from 'react';
import '../habitaciones/habitaciones.css';

interface FormaPago {
  id: number;
  nombre: string;
  descripcion: string | null;
  activo: boolean;
}

// Catálogo de formas de pago (RN12; DER FORMA_PAGO).
// Las que se dejan de aceptar se marcan como inactivas: no se borran, para conservar los pagos que ya las usaron.
export default function FormasPagoPage() {
  const [lista, setLista] = useState<FormaPago[]>([]);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [editando, setEditando] = useState<FormaPago | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const r = await fetch('/api/formas-pago', { cache: 'no-store' });
    const json = await r.json();
    if (!r.ok) setError(json.error ?? 'No se pudieron cargar las formas de pago.');
    else setLista(json.datos);
  }, []);

  useEffect(() => {
    fetch('/api/formas-pago', { cache: 'no-store' })
      .then((r) => r.json().then((json) => ({ ok: r.ok, json })))
      .then(({ ok, json }) => {
        if (!ok) throw new Error(json.error ?? 'No se pudieron cargar las formas de pago.');
        setLista(json.datos);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    if (!nombre.trim()) return setError('El nombre es obligatorio.');

    const r = await fetch(editando ? `/api/formas-pago/${editando.id}` : '/api/formas-pago', {
      method: editando ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, descripcion, activo: editando ? editando.activo : true }),
    });
    const json = await r.json();
    if (!r.ok) return setError(json.error ?? 'No se pudo guardar.');
    setAviso(json.mensaje);
    setNombre('');
    setDescripcion('');
    setEditando(null);
    await cargar();
  }

  async function alternarActiva(f: FormaPago) {
    setError(null);
    const r = await fetch(`/api/formas-pago/${f.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: f.nombre, descripcion: f.descripcion, activo: !f.activo }),
    });
    const json = await r.json();
    if (!r.ok) return setError(json.error ?? 'No se pudo actualizar.');
    setAviso(f.activo ? `"${f.nombre}" quedó inactiva: no se usa en pagos nuevos.` : `"${f.nombre}" quedó activa.`);
    await cargar();
  }

  function editar(f: FormaPago) {
    setEditando(f);
    setNombre(f.nombre);
    setDescripcion(f.descripcion ?? '');
  }

  return (
    <main className="pagina">
      <h1 className="titulo">Formas de pago</h1>
      <p className="subtitulo">
        Medios de pago que acepta la hostería. En transferencias y tarjetas se pide el número de operación o de cupón;
        en efectivo no.
      </p>

      {aviso && <p className="aviso">{aviso}</p>}
      {error && <p className="aviso">{error}</p>}

      <form className="formulario" onSubmit={guardar}>
        <h2>{editando ? `Editar "${editando.nombre}"` : 'Nueva forma de pago'}</h2>
        <div className="campos">
          <label>
            Nombre
            <input value={nombre} maxLength={50} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Transferencia" />
          </label>
          <label>
            Descripción (opcional)
            <input value={descripcion} maxLength={200} onChange={(e) => setDescripcion(e.target.value)} />
          </label>
        </div>
        <div className="acciones" style={{ marginTop: 14 }}>
          <button type="submit" className="boton">
            Guardar
          </button>
          {editando && (
            <button
              type="button"
              className="boton boton-secundario"
              onClick={() => {
                setEditando(null);
                setNombre('');
                setDescripcion('');
              }}
            >
              Cancelar
            </button>
          )}
        </div>
      </form>

      {lista.length === 0 ? (
        <p>Todavía no hay formas de pago cargadas. Sin formas de pago no se pueden registrar pagos.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Descripción</th>
              <th>Estado</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((f) => (
              <tr key={f.id} className={f.activo ? undefined : 'fila-anulada'}>
                <td>{f.nombre}</td>
                <td>{f.descripcion ?? '-'}</td>
                <td>{f.activo ? 'Activa' : 'Inactiva'}</td>
                <td>
                  <button className="boton boton-secundario" onClick={() => editar(f)}>
                    Editar
                  </button>
                  <button className="boton boton-secundario" onClick={() => alternarActiva(f)}>
                    {f.activo ? 'Desactivar' : 'Activar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
