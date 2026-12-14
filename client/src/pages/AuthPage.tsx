import {
  USER_ROLES,
  loginRequestSchema,
  registerRequestSchema,
  type UserRole,
} from '@codesync/shared';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { ApiClientError } from '../lib/api';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export function AuthPage({ mode }: AuthPageProps) {
  const navigate = useNavigate();
  const { user, isLoading, login, register } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('CANDIDATE');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isLoading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const isRegister = mode === 'register';

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);

    if (isRegister) {
      const parsed = registerRequestSchema.safeParse({ email, password, role });
      if (!parsed.success) {
        setErrorMessage(parsed.error.issues[0]?.message ?? 'Datos de registro inválidos');
        return;
      }

      setIsSubmitting(true);
      try {
        await register(parsed.data);
        void navigate('/dashboard', { replace: true });
      } catch (error: unknown) {
        setErrorMessage(
          error instanceof ApiClientError ? error.message : 'No se pudo completar el registro',
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const parsed = loginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Credenciales inválidas');
      return;
    }

    setIsSubmitting(true);
    try {
      await login(parsed.data);
      void navigate('/dashboard', { replace: true });
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'No se pudo iniciar sesión',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
        <div className="mb-6">
          <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 border border-emerald-500/20">
            CodeSync AI
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-white">
            {isRegister ? 'Crear cuenta' : 'Iniciar sesión'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {isRegister
              ? 'Regístrate como entrevistador o candidato para iniciar entrevistas.'
              : 'Accede a tus salas colaborativas de entrevista técnica.'}
          </p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
            {errorMessage}
          </div>
        )}

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-medium uppercase tracking-wider text-slate-300"
            >
              Correo electrónico
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="dev@codesync.ai"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-medium uppercase tracking-wider text-slate-300"
            >
              Contraseña
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isRegister ? 'Mínimo 8 caracteres' : '••••••••'}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {isRegister && (
            <div>
              <label
                htmlFor="role"
                className="block text-xs font-medium uppercase tracking-wider text-slate-300"
              >
                Rol
              </label>
              <select
                id="role"
                value={role}
                onChange={(event) => setRole(event.target.value as UserRole)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                {USER_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item === 'INTERVIEWER'
                      ? 'Entrevistador (INTERVIEWER)'
                      : 'Candidato (CANDIDATE)'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Procesando...' : isRegister ? 'Crear cuenta' : 'Entrar a CodeSync'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          {isRegister ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?'}{' '}
          <Link
            to={isRegister ? '/login' : '/register'}
            className="font-medium text-emerald-400 hover:text-emerald-300"
          >
            {isRegister ? 'Inicia sesión' : 'Regístrate'}
          </Link>
        </p>
      </section>
    </main>
  );
}
