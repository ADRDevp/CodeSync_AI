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
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../context/useAuth';
import { ApiClientError, createRoomApi, listRoomsApi } from '../lib/api';

export function DashboardPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage>(DEFAULT_LANGUAGE);
  const [selectedInterviewType, setSelectedInterviewType] =
    useState<InterviewType>(DEFAULT_INTERVIEW_TYPE);
  const [joinSlug, setJoinSlug] = useState('');
  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

    const parsed = roomSlugParamSchema.safeParse({ slug: joinSlug });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Código de sala inválido');
      return;
    }

    void navigate(`/room/${parsed.data.slug}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link to="/dashboard" className="focus:outline-none">
              <BrandLogo size="md" />
            </Link>
            <span className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs font-mono text-emerald-400">
              {user?.role}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-slate-300 sm:inline">{user?.email}</span>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-8">
        {errorMessage && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
            {errorMessage}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <h2 className="text-lg font-semibold text-white">Nueva sala de entrevista</h2>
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
                  value={selectedLanguage}
                  onChange={(event) => setSelectedLanguage(event.target.value as SupportedLanguage)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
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
                  value={selectedInterviewType}
                  onChange={(event) =>
                    setSelectedInterviewType(event.target.value as InterviewType)
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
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
                className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreating ? 'Creando sala...' : 'Crear sala'}
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <h2 className="text-lg font-semibold text-white">Unirse por código</h2>
            <p className="mt-1 text-sm text-slate-400">
              Introduce el slug compartido por el entrevistador (ejemplo: ab12-cd34).
            </p>

            <form onSubmit={handleJoinRoom} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="slug"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Código / Slug de sala
                </label>
                <input
                  id="slug"
                  type="text"
                  required
                  value={joinSlug}
                  onChange={(event) => setJoinSlug(event.target.value)}
                  placeholder="abcd-1234"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
              >
                Unirse a la sala
              </button>
            </form>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Salas creadas recientemente</h2>
            <span className="text-xs text-slate-400">{rooms.length} salas</span>
          </div>

          {isLoadingRooms ? (
            <p className="mt-4 text-sm text-slate-400">Cargando salas...</p>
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
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-white">{room.slug}</span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-mono text-slate-300">
                      {room.language}
                    </span>
                    <span className="rounded bg-sky-500/10 border border-sky-500/20 px-2 py-0.5 text-xs text-sky-300">
                      {INTERVIEW_TYPE_LABELS[room.interviewType]}
                    </span>
                    <span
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
                    <span className="text-xs text-slate-500">
                      {new Date(room.createdAt).toLocaleString()}
                    </span>
                    <Link
                      to={`/room/${room.slug}`}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-700"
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
