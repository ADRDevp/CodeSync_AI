import {
  USER_ROLES,
  loginRequestSchema,
  registerRequestSchema,
  type UserRole,
} from '@codesync/shared';
import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../context/useAuth';
import { ApiClientError } from '../lib/api';

interface AuthPageProps {
  mode: 'login' | 'register';
}

interface AuthFieldErrors {
  email?: string;
  password?: string;
  role?: string;
}

export function AuthPage({ mode }: AuthPageProps) {
  const navigate = useNavigate();
  const { user, isLoading, login, register } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('CANDIDATE');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const roleSelectRef = useRef<HTMLSelectElement | null>(null);

  if (!isLoading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const isRegister = mode === 'register';

  function applyFieldErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): void {
    const nextErrors: AuthFieldErrors = {};
    let firstField: keyof AuthFieldErrors | null = null;

    for (const issue of issues) {
      const key = issue.path[0];
      if (key === 'email' || key === 'password' || key === 'role') {
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
        if (firstField === null) {
          firstField = key;
        }
      }
    }

    setFieldErrors(nextErrors);

    if (firstField === 'email') {
      emailInputRef.current?.focus();
    } else if (firstField === 'password') {
      passwordInputRef.current?.focus();
    } else if (firstField === 'role') {
      roleSelectRef.current?.focus();
    } else {
      setErrorMessage(issues[0]?.message ?? 'Revisa los datos ingresados');
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    if (isRegister) {
      const parsed = registerRequestSchema.safeParse({ email, password, role });
      if (!parsed.success) {
        applyFieldErrors(parsed.error.issues);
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
      applyFieldErrors(parsed.error.issues);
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
    <main
      id="main-content"
      className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6"
    >
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo size="lg" showWordmark={false} />
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-white text-balance">
            {isRegister ? 'Crear cuenta' : 'Iniciar sesión'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {isRegister
              ? 'Regístrate como entrevistador o candidato para iniciar entrevistas.'
              : 'Accede a tus salas colaborativas de entrevista técnica.'}
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="mb-4 rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-medium uppercase tracking-wider text-slate-300"
            >
              Correo electrónico
            </label>
            <input
              ref={emailInputRef}
              id="email"
              name="email"
              type="email"
              inputMode="email"
              required
              spellCheck={false}
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.email;
                    return next;
                  });
                }
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              {...(fieldErrors.email ? { 'aria-describedby': 'email-error' } : {})}
              placeholder="dev@codesync.ai…"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            />
            {fieldErrors.email && (
              <p id="email-error" role="alert" className="mt-1 text-xs text-rose-300">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-medium uppercase tracking-wider text-slate-300"
            >
              Contraseña
            </label>
            <input
              ref={passwordInputRef}
              id="password"
              name="password"
              type="password"
              required
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.password;
                    return next;
                  });
                }
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              {...(fieldErrors.password ? { 'aria-describedby': 'password-error' } : {})}
              placeholder={isRegister ? 'Mínimo 8 caracteres…' : 'Tu contraseña…'}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            />
            {fieldErrors.password && (
              <p id="password-error" role="alert" className="mt-1 text-xs text-rose-300">
                {fieldErrors.password}
              </p>
            )}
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
                ref={roleSelectRef}
                id="role"
                name="role"
                value={role}
                onChange={(event) => {
                  setRole(event.target.value as UserRole);
                  if (fieldErrors.role) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.role;
                      return next;
                    });
                  }
                }}
                aria-invalid={Boolean(fieldErrors.role)}
                {...(fieldErrors.role ? { 'aria-describedby': 'role-error' } : {})}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {USER_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item === 'INTERVIEWER'
                      ? 'Entrevistador (INTERVIEWER)'
                      : 'Candidato (CANDIDATE)'}
                  </option>
                ))}
              </select>
              {fieldErrors.role && (
                <p id="role-error" role="alert" className="mt-1 text-xs text-rose-300">
                  {fieldErrors.role}
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting && (
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded-full border-2 border-slate-950/30 border-t-slate-950 motion-safe:animate-spin"
              />
            )}
            {isSubmitting ? 'Procesando…' : isRegister ? 'Crear cuenta' : 'Entrar a CodeSync'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          {isRegister ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?'}{' '}
          <Link
            to={isRegister ? '/login' : '/register'}
            className="rounded font-medium text-emerald-400 transition-colors hover:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
          >
            {isRegister ? 'Inicia sesión' : 'Regístrate'}
          </Link>
        </p>
      </section>
    </main>
  );
}
