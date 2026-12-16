import {
  DEFAULT_INTERVIEW_TYPE,
  DEFAULT_LANGUAGE,
  INTERVIEW_TYPES,
  INTERVIEW_TYPE_LABELS,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  roomSlugParamSchema,
  type InterviewType,
  type RoomDTO,
  type SupportedLanguage,
} from '@codesync/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../context/useAuth';
import { ApiClientError, createRoomApi, listRoomsApi } from '../lib/api';
import { formatDateTime } from '../lib/format';

export function DashboardPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage>(DEFAULT_LANGUAGE);
  const [selectedInterviewType, setSelectedInterviewType] =
    useState<InterviewType>(DEFAULT_INTERVIEW_TYPE);
  const [joinSlug, setJoinSlug] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const slugInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    void listRoomsApi()
      .then((response) => {
        if (!cancelled) {
          setRooms(response.rooms);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : 'No se pudieron cargar tus salas',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingRooms(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setIsCreating(true);

    try {
      const response = await createRoomApi({
        language: selectedLanguage,
        interviewType: selectedInterviewType,
      });
      void navigate(`/room/${response.room.slug}`);
    } catch (error: unknown) {
      setErrorMessage(error instanceof ApiClientError ? error.message : 'No se pudo crear la sala');
    } finally {
      setIsCreating(false);
    }
  }

  function handleJoinRoom(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErrorMessage(null);
    setSlugError(null);

    const parsed = roomSlugParamSchema.safeParse({ slug: joinSlug });
    if (!parsed.success) {
      setSlugError(parsed.error.issues[0]?.message ?? 'Código de sala inválido');
      slugInputRef.current?.focus();
      return;
    }

    void navigate(`/room/${parsed.data.slug}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-950 focus:outline-none focus:ring-2 focus:ring-white"
      >
        Saltar al contenido principal
      </a>

      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/dashboard"
              className="rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
            >
              <BrandLogo size="md" />
            </Link>
            <span
              translate="no"
              className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs font-mono text-emerald-400"
            >
              {user?.role}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-4">
            <span
              translate="no"
              className="hidden max-w-[220px] truncate text-sm text-slate-300 sm:inline"
            >
              {user?.email}
            </span>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-6 py-8 space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white text-balance">
            Panel de Entrevistas
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Crea una nueva sala colaborativa o únete a una entrevista existente mediante su código.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <h2 className="text-lg font-semibold text-white text-balance">
              Nueva sala de entrevista
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Genera un código único de sala con editor colaborativo listo para usar.
            </p>

            <form onSubmit={(event) => void handleCreateRoom(event)} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="language"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Lenguaje inicial
                </label>
                <select
                  id="language"
                  name="language"
                  value={selectedLanguage}
                  onChange={(event) => setSelectedLanguage(event.target.value as SupportedLanguage)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {LANGUAGE_LABELS[lang]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="interview-type"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Tipo de entrevista
                </label>
                <select
                  id="interview-type"
                  name="interviewType"
                  value={selectedInterviewType}
                  onChange={(event) =>
                    setSelectedInterviewType(event.target.value as InterviewType)
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  {INTERVIEW_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {INTERVIEW_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={isCreating}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreating && (
                  <span
                    aria-hidden="true"
                    className="inline-block h-3.5 w-3.5 rounded-full border-2 border-slate-950/30 border-t-slate-950 motion-safe:animate-spin"
                  />
                )}
                {isCreating ? 'Creando sala…' : 'Crear sala'}
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <h2 className="text-lg font-semibold text-white text-balance">Unirse por código</h2>
            <p className="mt-1 text-sm text-slate-400">
              Introduce el slug compartido por el entrevistador (ejemplo: ab12-cd34).
            </p>

            <form noValidate onSubmit={handleJoinRoom} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="slug"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Código / Slug de sala
                </label>
                <input
                  ref={slugInputRef}
                  id="slug"
                  name="slug"
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={joinSlug}
                  onChange={(event) => {
                    setJoinSlug(event.target.value);
                    if (slugError) {
                      setSlugError(null);
                    }
                  }}
                  aria-invalid={Boolean(slugError)}
                  {...(slugError ? { 'aria-describedby': 'slug-error' } : {})}
                  placeholder="abcd-1234…"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-white placeholder-slate-500 transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                />
                {slugError && (
                  <p id="slug-error" role="alert" className="mt-1 text-xs text-rose-300">
                    {slugError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
              >
                Unirse a la sala
              </button>
            </form>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-white text-balance">
              Salas creadas recientemente
            </h2>
            <span className="text-xs tabular-nums text-slate-400">
              {rooms.length} {rooms.length === 1 ? 'sala' : 'salas'}
            </span>
          </div>

          {isLoadingRooms ? (
            <p role="status" aria-live="polite" className="mt-4 text-sm text-slate-400">
              Cargando salas…
            </p>
          ) : rooms.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              Todavía no has creado ninguna sala. Crea una arriba para comenzar.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-800">
              {rooms.map((room) => (
                <div
                  key={room.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span
                      translate="no"
                      className="max-w-[180px] truncate font-mono text-sm font-semibold text-white"
                    >
                      {room.slug}
                    </span>
                    <span
                      translate="no"
                      className="rounded bg-slate-800 px-2 py-0.5 text-xs font-mono text-slate-300"
                    >
                      {room.language}
                    </span>
                    <span className="rounded bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 text-xs text-sky-300">
                      {INTERVIEW_TYPE_LABELS[room.interviewType]}
                    </span>
                    <span
                      translate="no"
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        room.status === 'ACTIVE'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {room.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <time dateTime={room.createdAt} className="text-xs tabular-nums text-slate-400">
                      {formatDateTime(room.createdAt)}
                    </time>
                    <Link
                      to={`/room/${room.slug}`}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    >
                      Abrir sala
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
