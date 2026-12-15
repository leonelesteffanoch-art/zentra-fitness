'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { iniciarSesion } from '@/services/authService';
import { useAuth } from '@/components/AuthProvider';

export function LoginForm() {
  const router = useRouter();
  const { perfil, loading, setPerfilDirecto } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarClave, setMostrarClave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!loading && perfil) {
      router.replace('/recepcion');
    }
  }, [loading, perfil, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Ingresa tu correo y contraseña.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      const perfilActivo = await iniciarSesion(email.trim(), password);
      setPerfilDirecto(perfilActivo);
      setEmail('');
      setPassword('');
      router.replace('/recepcion');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div>
        <label htmlFor="email" className="label">
          Correo
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          className="field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor="password" className="label">
          Contraseña
        </label>
        <div className="relative">
          <input
            id="password"
            type={mostrarClave ? 'text' : 'password'}
            autoComplete="current-password"
            required
            className="field !pr-11"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setMostrarClave((v) => !v)}
            aria-label={mostrarClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-muted transition-colors hover:bg-surface-2 hover:text-bone"
          >
            {mostrarClave ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-sm border-l-2 border-bad bg-bad/10 px-3 py-2 text-sm text-bad">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={enviando}
        className="btn btn-primary w-full"
      >
        {enviando && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" />}
        Ingresar
      </button>
    </form>
  );
}
