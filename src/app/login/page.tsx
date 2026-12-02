'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import './login.css';

// Ingreso del encargado: único usuario operativo del sistema.
// USUARIO según el DER: nombre_usuario VARCHAR(50); la contraseña se guarda como hash.
export default function LoginPage() {
  const router = useRouter();
  const [usuario, setUsuario] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ingresando, setIngresando] = useState(false);

  async function ingresar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!usuario.trim() || !contrasena) {
      setError('Completá el usuario y la contraseña.');
      return;
    }

    setIngresando(true);
    try {
      const respuesta = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombreUsuario: usuario.trim(), contrasena }),
      });
      const json = await respuesta.json();

      if (respuesta.ok) {
        router.push('/');
        router.refresh();
      } else if (respuesta.status === 401) {
        setError('Usuario o contraseña incorrectos.');
      } else {
        setError(json.error ?? 'No se pudo iniciar sesión.');
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setIngresando(false);
    }
  }

  return (
    <main className="login">
      <form className="login-caja" onSubmit={ingresar}>
        <h1>Hostería ATEP</h1>
        <p className="login-subtitulo">Ingreso del encargado</p>

        <label>
          Usuario
          <input
            value={usuario}
            maxLength={50}
            autoComplete="username"
            autoFocus
            onChange={(e) => setUsuario(e.target.value)}
          />
        </label>

        <label>
          Contraseña
          <input
            type="password"
            value={contrasena}
            autoComplete="current-password"
            onChange={(e) => setContrasena(e.target.value)}
          />
        </label>

        {error && <p className="login-error">{error}</p>}

        <button type="submit" disabled={ingresando}>
          {ingresando ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
    </main>
  );
}