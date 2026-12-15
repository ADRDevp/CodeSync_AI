import {
  DEFAULT_INTERVIEW_TYPE,
  DEFAULT_LANGUAGE,
  INTERVIEW_TYPE_LABELS,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  type AiEvaluationDTO,
  type RoomDetailDTO,
  type SupportedLanguage,
} from '@codesync/shared';
import Editor, { type OnMount } from '@monaco-editor/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MonacoBinding } from 'y-monaco';
import { BrandLogo } from '../components/BrandLogo';
import { ChatPanel } from '../components/ChatPanel';
import { EvaluationReportModal } from '../components/EvaluationReportModal';
import { VideoCallPanel } from '../components/VideoCallPanel';
import { useAuth } from '../context/useAuth';
import { useRoomRealtime } from '../hooks/useRoomRealtime';
import { useWebRTC } from '../hooks/useWebRTC';
import { ApiClientError, evaluateRoomApi, finishRoomApi, getRoomApi } from '../lib/api';

const DEFAULT_SNIPPETS: Record<SupportedLanguage, string> = {
  javascript: `// CodeSync AI - JavaScript\nfunction solve(input) {\n  return input;\n}\n`,
  typescript: `// CodeSync AI - TypeScript\nexport function solve(input: number[]): number {\n  return input.reduce((acc, n) => acc + n, 0);\n}\n`,
  python: `# CodeSync AI - Python\ndef solve(nums: list[int]) -> int:\n    return sum(nums)\n`,
  java: `// CodeSync AI - Java\npublic class Solution {\n    public static void main(String[] args) {\n        System.out.println("CodeSync AI");\n    }\n}\n`,
  cpp: `// CodeSync AI - C++\n#include <iostream>\n\nint main() {\n    std::cout << "CodeSync AI" << std::endl;\n    return 0;\n}\n`,
};

function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

function normalizeClipboardText(value: string): string {
  return value.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
}

function escapeCssContent(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', ' ');
}

function extractAwarenessUser(state: unknown): { name: string; color: string } | null {
  if (typeof state !== 'object' || state === null || !('user' in state)) {
    return null;
  }

  const userVal = state.user;
  if (typeof userVal !== 'object' || userVal === null) {
    return null;
  }

  const name = 'name' in userVal && typeof userVal.name === 'string' ? userVal.name : null;
  const color = 'color' in userVal && typeof userVal.color === 'string' ? userVal.color : null;

  if (!name || !color) {
    return null;
  }

  return { name, color };
}

export function RoomPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user, token } = useAuth();

  const [room, setRoom] = useState<RoomDetailDTO | null>(null);
  const [evaluation, setEvaluation] = useState<AiEvaluationDTO | null>(null);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [language, setLanguage] = useState<SupportedLanguage>(DEFAULT_LANGUAGE);
  const [isLoading, setIsLoading] = useState(true);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [pasteWarning, setPasteWarning] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [editorInstance, setEditorInstance] = useState<Parameters<OnMount>[0] | null>(null);

  const bindingRef = useRef<MonacoBinding | null>(null);
  const seededInitialRef = useRef(false);
  const lastInternalCopyRef = useRef<string | null>(null);
  const pasteWarningTimerRef = useRef<number | null>(null);

  const handleRemoteLanguageChange = useCallback((nextLanguage: SupportedLanguage) => {
    setLanguage(nextLanguage);
    setRoom((prev) => (prev ? { ...prev, language: nextLanguage } : prev));
  }, []);

  const handleRemoteRoomFinished = useCallback(() => {
    setRoom((prev) => (prev ? { ...prev, status: 'FINISHED' } : prev));
  }, []);

  const handleSocketError = useCallback((error: { message: string }) => {
    setErrorMessage(error.message);
  }, []);

  const {
    session,
    socket,
    participants,
    messages,
    proctorAlerts,
    connectionStatus,
    synced,
    sendChatMessage,
    emitLanguageChange,
    emitProctorAlert,
  } = useRoomRealtime({
    slug: room ? room.slug : undefined,
    token,
    user,
    onLanguageChange: handleRemoteLanguageChange,
    onRoomFinished: handleRemoteRoomFinished,
    onSocketError: handleSocketError,
  });

  const interviewType = room ? room.interviewType : DEFAULT_INTERVIEW_TYPE;
  const isFinished = room?.status === 'FINISHED';

  const {
    localCameraStream,
    localScreenStream,
    remotePeers,
    p2pConnectionState,
    cameraEnabled,
    micEnabled,
    screenSharing,
    mediaError,
    clearMediaError,
    toggleCamera,
    toggleMic,
    toggleScreenShare,
  } = useWebRTC({
    enabled: Boolean(room && interviewType !== 'CODE_ONLY' && !isFinished),
    roomSlug: room?.slug,
    socket,
    currentUserId: user?.id,
    currentUserRole: user?.role,
    participants,
    interviewType,
    onProctorAlert: emitProctorAlert,
  });

  useEffect(() => {
    if (!editorInstance || user?.role !== 'CANDIDATE') {
      return;
    }

    const domNode = editorInstance.getDomNode();
    if (!domNode) {
      return;
    }

    const showBlockedToast = (): void => {
      setPasteWarning(
        'Pegado externo deshabilitado en modo candidato. Solo puedes pegar código copiado dentro de este editor.',
      );
      if (pasteWarningTimerRef.current !== null) {
        window.clearTimeout(pasteWarningTimerRef.current);
      }
      pasteWarningTimerRef.current = window.setTimeout(() => {
        setPasteWarning(null);
        pasteWarningTimerRef.current = null;
      }, 4500);
    };

    const captureSelection = (): void => {
      const model = editorInstance.getModel();
      const selection = editorInstance.getSelection();
      if (model && selection && !selection.isEmpty()) {
        lastInternalCopyRef.current = normalizeClipboardText(model.getValueInRange(selection));
        return;
      }

      const domSelected = window.getSelection()?.toString() ?? '';
      if (domSelected.length > 0) {
        lastInternalCopyRef.current = normalizeClipboardText(domSelected);
      }
    };

    const handleCopy = (): void => {
      captureSelection();
    };

    const handleCut = (): void => {
      captureSelection();
    };

    const handlePaste = (event: ClipboardEvent): void => {
      const incoming = normalizeClipboardText(event.clipboardData?.getData('text/plain') ?? '');
      const allowedInternal =
        incoming.length > 0 &&
        lastInternalCopyRef.current !== null &&
        incoming === lastInternalCopyRef.current;

      if (!allowedInternal) {
        event.preventDefault();
        event.stopPropagation();
        showBlockedToast();
        emitProctorAlert('EXTERNAL_PASTE_ATTEMPT');
      }
    };

    const handleDrop = (event: DragEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      showBlockedToast();
      emitProctorAlert('EXTERNAL_PASTE_ATTEMPT');
    };

    domNode.addEventListener('copy', handleCopy, { capture: true });
    domNode.addEventListener('cut', handleCut, { capture: true });
    domNode.addEventListener('paste', handlePaste, { capture: true });
    domNode.addEventListener('drop', handleDrop, { capture: true });

    return () => {
      domNode.removeEventListener('copy', handleCopy, { capture: true });
      domNode.removeEventListener('cut', handleCut, { capture: true });
      domNode.removeEventListener('paste', handlePaste, { capture: true });
      domNode.removeEventListener('drop', handleDrop, { capture: true });
      if (pasteWarningTimerRef.current !== null) {
        window.clearTimeout(pasteWarningTimerRef.current);
        pasteWarningTimerRef.current = null;
      }
    };
  }, [editorInstance, user?.role, emitProctorAlert]);

  useEffect(() => {
    if (!slug) {
      setErrorMessage('Código de sala no especificado');
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    seededInitialRef.current = false;
    setIsLoading(true);
    setErrorMessage(null);

    void getRoomApi(slug)
      .then((response) => {
        if (cancelled) {
          return;
        }
        const loadedRoom = response.room;
        const resolvedLanguage = isSupportedLanguage(loadedRoom.language)
          ? loadedRoom.language
          : DEFAULT_LANGUAGE;

        setRoom(loadedRoom);
        setEvaluation(loadedRoom.latestEvaluation);
        setLanguage(resolvedLanguage);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : 'No se pudo cargar la sala',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!editorInstance || !session) {
      return;
    }

    const model = editorInstance.getModel();
    if (!model) {
      return;
    }

    const binding = new MonacoBinding(
      session.ydoc.getText('monaco'),
      model,
      new Set([editorInstance]),
      session.awareness,
    );
    bindingRef.current = binding;

    return () => {
      binding.destroy();
      bindingRef.current = null;
    };
  }, [editorInstance, session]);

  useEffect(() => {
    if (!session || !synced || !room || seededInitialRef.current) {
      return;
    }

    seededInitialRef.current = true;
    const yText = session.ydoc.getText('monaco');

    if (
      yText.length === 0 &&
      !room.latestSnapshot &&
      room.status === 'ACTIVE' &&
      user?.id === room.createdById
    ) {
      const initialLang = isSupportedLanguage(room.language) ? room.language : DEFAULT_LANGUAGE;
      session.ydoc.transact(() => {
        yText.insert(0, DEFAULT_SNIPPETS[initialLang]);
      }, 'initial-template');
    }
  }, [session, synced, room, user?.id]);

  useEffect(() => {
    if (!session) {
      return;
    }

    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-codesync-awareness', 'true');
    document.head.appendChild(styleEl);

    const updateCursorStyles = (): void => {
      const rules: string[] = [];

      session.awareness.getStates().forEach((state, clientId) => {
        if (clientId === session.awareness.clientID) {
          return;
        }

        const remoteUser = extractAwarenessUser(state);
        if (!remoteUser) {
          return;
        }

        const safeName = escapeCssContent(remoteUser.name);
        rules.push(
          `.yRemoteSelection-${clientId} { background-color: ${remoteUser.color}; }`,
          `.yRemoteSelectionHead-${clientId} { border-color: ${remoteUser.color}; }`,
          `.yRemoteSelectionHead-${clientId}::after { content: "${safeName}"; background-color: ${remoteUser.color}; }`,
        );
      });

      styleEl.textContent = rules.join('\n');
    };

    updateCursorStyles();
    session.awareness.on('change', updateCursorStyles);

    return () => {
      session.awareness.off('change', updateCursorStyles);
      styleEl.remove();
    };
  }, [session]);

  const handleEditorMount: OnMount = useCallback((editor) => {
    setEditorInstance(editor);
  }, []);

  function handleLanguageChange(nextLanguage: SupportedLanguage): void {
    setLanguage(nextLanguage);
    emitLanguageChange(nextLanguage);
  }

  async function handleCopySlug(): Promise<void> {
    if (!room) {
      return;
    }
    try {
      await navigator.clipboard.writeText(room.slug);
      setCopiedSlug(true);
      window.setTimeout(() => setCopiedSlug(false), 1800);
    } catch {
      setCopiedSlug(false);
    }
  }

  async function handleFinishAndEvaluate(): Promise<void> {
    if (!room || isEvaluating) {
      return;
    }

    setIsEvaluating(true);
    setErrorMessage(null);

    try {
      if (room.status === 'ACTIVE') {
        const finishResponse = await finishRoomApi(room.slug);
        setRoom((prev) => (prev ? { ...prev, status: finishResponse.room.status } : prev));
      }

      const evalResponse = await evaluateRoomApi(room.slug);
      setEvaluation(evalResponse.evaluation);
      setIsReportOpen(true);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo completar la evaluación de la entrevista',
      );
    } finally {
      setIsEvaluating(false);
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center">
        <p className="text-sm text-slate-400">Cargando sala colaborativa...</p>
      </div>
    );
  }

  if (!room) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <section className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center space-y-4">
          <h1 className="text-xl font-bold text-white">Sala no disponible</h1>
          <p className="text-sm text-rose-300">{errorMessage ?? 'La sala solicitada no existe.'}</p>
          <Link
            to="/dashboard"
            className="inline-block rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Volver al Dashboard
          </Link>
        </section>
      </main>
    );
  }

  const roomIsFinished = room.status === 'FINISHED';
  const isCreatorInterviewer = user?.role === 'INTERVIEWER' && user.id === room.createdById;
  const canFinish = isCreatorInterviewer && room.status === 'ACTIVE';

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-5 py-3">
        <div className="flex items-center gap-3">
          <Link
            to="/dashboard"
            aria-label="CodeSync AI Dashboard"
            className="flex items-center transition hover:opacity-90"
          >
            <BrandLogo size="sm" showWordmark={false} />
          </Link>
          <Link
            to="/dashboard"
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            ← Dashboard
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-xs uppercase tracking-wider text-slate-400">Sala</span>
            <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-sm font-semibold text-white">
              {room.slug}
            </span>
            <button
              type="button"
              onClick={() => void handleCopySlug()}
              className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              {copiedSlug ? 'Copiado' : 'Copiar'}
            </button>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              roomIsFinished
                ? 'border border-amber-500/30 bg-amber-500/15 text-amber-300'
                : 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {room.status}
          </span>
          <span className="hidden rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-300 sm:inline-flex">
            {INTERVIEW_TYPE_LABELS[room.interviewType]}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="room-language" className="text-xs text-slate-400">
            Lenguaje:
          </label>
          <select
            id="room-language"
            value={language}
            disabled={roomIsFinished}
            onChange={(event) => handleLanguageChange(event.target.value as SupportedLanguage)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none disabled:opacity-60"
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {LANGUAGE_LABELS[lang]}
              </option>
            ))}
          </select>
        </div>
      </header>

      {pasteWarning && (
        <div className="border-b border-amber-500/40 bg-amber-950/80 px-5 py-2 text-xs text-amber-200 flex items-center justify-between">
          <span>{pasteWarning}</span>
          <button
            type="button"
            onClick={() => setPasteWarning(null)}
            className="text-amber-300 hover:text-white"
          >
            Cerrar
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="border-b border-rose-500/40 bg-rose-950/70 px-5 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-300 hover:text-white"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        <section className="h-[55vh] w-full border-b border-slate-800 lg:h-full lg:w-[70%] lg:border-b-0 lg:border-r">
          <Editor
            height="100%"
            theme="vs-dark"
            language={language}
            defaultValue=""
            onMount={handleEditorMount}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              automaticLayout: true,
              scrollBeyondLastLine: false,
              readOnly: roomIsFinished || !synced,
            }}
          />
        </section>

        <ChatPanel
          creatorEmail={room.createdBy.email}
          currentUserId={user?.id}
          participants={participants}
          messages={messages}
          proctorAlerts={proctorAlerts}
          connectionStatus={connectionStatus}
          onSendMessage={sendChatMessage}
          topSlot={
            room.interviewType !== 'CODE_ONLY' ? (
              <VideoCallPanel
                interviewType={room.interviewType}
                currentUserEmail={user?.email ?? ''}
                currentUserRole={user?.role}
                isFinished={roomIsFinished}
                localCameraStream={localCameraStream}
                localScreenStream={localScreenStream}
                remotePeers={remotePeers}
                p2pConnectionState={p2pConnectionState}
                cameraEnabled={cameraEnabled}
                micEnabled={micEnabled}
                screenSharing={screenSharing}
                mediaError={mediaError}
                onClearMediaError={clearMediaError}
                onToggleCamera={toggleCamera}
                onToggleMic={toggleMic}
                onToggleScreenShare={toggleScreenShare}
              />
            ) : undefined
          }
          footer={
            <>
              {roomIsFinished && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Entrevista finalizada. El editor está en modo solo lectura.
                </div>
              )}

              {evaluation && (
                <button
                  type="button"
                  onClick={() => setIsReportOpen(true)}
                  className="w-full rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20"
                >
                  Ver reporte de IA ({evaluation.score}/100)
                </button>
              )}

              {canFinish ? (
                <button
                  type="button"
                  disabled={isEvaluating}
                  onClick={() => void handleFinishAndEvaluate()}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isEvaluating ? 'Finalizando y evaluando con IA...' : 'Finalizar y Evaluar'}
                </button>
              ) : roomIsFinished && isCreatorInterviewer && !evaluation ? (
                <button
                  type="button"
                  disabled={isEvaluating}
                  onClick={() => void handleFinishAndEvaluate()}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isEvaluating ? 'Evaluando con IA...' : 'Evaluar con IA'}
                </button>
              ) : (
                !roomIsFinished && (
                  <p className="text-center text-xs text-slate-400">
                    Solo el entrevistador creador puede finalizar y evaluar la sesión.
                  </p>
                )
              )}
            </>
          }
        />
      </div>

      {isReportOpen && evaluation && (
        <EvaluationReportModal
          evaluation={evaluation}
          language={LANGUAGE_LABELS[language]}
          roomSlug={room.slug}
          onClose={() => setIsReportOpen(false)}
        />
      )}
    </div>
  );
}
