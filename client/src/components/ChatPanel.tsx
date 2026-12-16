import type { ChatMessage, PresenceUser, ProctorAlertPayload } from '@codesync/shared';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ConnectionStatus } from '../hooks/useRoomRealtime';
import { formatTime } from '../lib/format';

interface ChatPanelProps {
  creatorEmail: string;
  currentUserId: string | undefined;
  participants: PresenceUser[];
  messages: ChatMessage[];
  proctorAlerts?: ProctorAlertPayload[];
  connectionStatus: ConnectionStatus;
  onSendMessage: (content: string) => void;
  topSlot?: ReactNode;
  footer?: ReactNode;
}

const STATUS_BADGE_MAP: Record<ConnectionStatus, { label: string; dotClass: string }> = {
  connected: { label: 'En vivo', dotClass: 'bg-emerald-400' },
  connecting: { label: 'Conectando…', dotClass: 'bg-amber-400 motion-safe:animate-pulse' },
  disconnected: { label: 'Desconectado', dotClass: 'bg-rose-400' },
};

const ALERT_LABELS: Record<ProctorAlertPayload['reason'], string> = {
  EXTERNAL_PASTE_ATTEMPT: 'Intento de pegado externo / drop bloqueado',
  SCREEN_SHARE_STOPPED: 'Detuvo la compartición de pantalla',
};

type TimelineEntry =
  | { kind: 'message'; key: string; timestamp: number; item: ChatMessage }
  | { kind: 'alert'; key: string; timestamp: number; item: ProctorAlertPayload };

export function ChatPanel({
  creatorEmail,
  currentUserId,
  participants,
  messages,
  proctorAlerts = [],
  connectionStatus,
  onSendMessage,
  topSlot,
  footer,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const timeline = useMemo<TimelineEntry[]>(() => {
    const entries: TimelineEntry[] = [
      ...messages.map((item) => ({
        kind: 'message' as const,
        key: `msg-${item.id}`,
        timestamp: Date.parse(item.createdAt) || 0,
        item,
      })),
      ...proctorAlerts.map((item, idx) => ({
        kind: 'alert' as const,
        key: `alert-${item.userId}-${item.createdAt}-${idx}`,
        timestamp: Date.parse(item.createdAt) || 0,
        item,
      })),
    ];

    entries.sort((a, b) => a.timestamp - b.timestamp);
    return entries;
  }, [messages, proctorAlerts]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bottomRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }, [timeline.length]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      return;
    }
    onSendMessage(trimmed);
    setDraft('');
  }

  const statusMeta = STATUS_BADGE_MAP[connectionStatus];

  return (
    <aside
      aria-label="Chat y participantes"
      className="flex h-[45vh] w-full flex-col bg-slate-900/70 lg:h-full lg:w-[30%]"
    >
      {topSlot}

      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white text-balance">
            Chat &amp; Participantes
          </h2>
          <p className="truncate text-xs text-slate-400">
            Sala de{' '}
            <span translate="no" className="text-slate-300">
              {creatorEmail}
            </span>
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200"
        >
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`} />
          {statusMeta.label}
        </span>
      </div>

      <div className="border-b border-slate-800 px-4 py-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 tabular-nums">
          Conectados ({participants.length})
        </p>
        {participants.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">Esperando participantes…</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {participants.map((participant) => (
              <span
                key={participant.id}
                className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 text-xs text-slate-200"
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: participant.color }}
                />
                <span translate="no" className="max-w-[130px] truncate">
                  {participant.email}
                </span>
                <span translate="no" className="text-[10px] font-mono text-slate-400">
                  {participant.role === 'INTERVIEWER' ? 'INT' : 'CAN'}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        className="flex-1 overflow-y-auto overscroll-contain p-3.5 space-y-2.5"
      >
        {timeline.length === 0 ? (
          <p className="text-center text-xs text-slate-500 py-6">
            Sin mensajes aún. Escribe para coordinar la entrevista.
          </p>
        ) : (
          timeline.map((entry) => {
            if (entry.kind === 'alert') {
              const alert = entry.item;
              return (
                <div
                  key={entry.key}
                  role="status"
                  className="rounded-xl border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300">Alerta de supervisión</span>
                    <time
                      dateTime={alert.createdAt}
                      className="text-[10px] tabular-nums text-amber-400/80 shrink-0"
                    >
                      {formatTime(alert.createdAt)}
                    </time>
                  </div>
                  <p className="mt-1 break-words text-amber-100">
                    <span translate="no" className="font-mono">
                      {alert.userEmail}
                    </span>
                    : {ALERT_LABELS[alert.reason]}
                  </p>
                </div>
              );
            }

            const message = entry.item;
            const isSelf = message.sender.id === currentUserId;
            return (
              <div
                key={entry.key}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isSelf
                    ? 'border-emerald-500/30 bg-emerald-950/30 ml-4'
                    : 'border-slate-800 bg-slate-950/70 mr-4'
                }`}
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span
                    translate="no"
                    className="min-w-0 font-semibold truncate"
                    style={{ color: message.sender.color }}
                  >
                    {message.sender.email}
                  </span>
                  <time
                    dateTime={message.createdAt}
                    className="text-[10px] tabular-nums text-slate-500 shrink-0"
                  >
                    {formatTime(message.createdAt)}
                  </time>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">
                  {message.content}
                </p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-slate-800 p-3 flex gap-2">
        <label htmlFor="chat-message-input" className="sr-only">
          Mensaje de chat
        </label>
        <input
          id="chat-message-input"
          name="message"
          type="text"
          autoComplete="off"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={connectionStatus !== 'connected'}
          placeholder={
            connectionStatus === 'connected' ? 'Escribe un mensaje…' : 'Reconectando al chat…'
          }
          maxLength={2000}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 transition-colors focus-visible:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={connectionStatus !== 'connected' || draft.trim().length === 0}
          className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Enviar
        </button>
      </form>

      {footer && <div className="border-t border-slate-800 p-4 space-y-3">{footer}</div>}
    </aside>
  );
}
