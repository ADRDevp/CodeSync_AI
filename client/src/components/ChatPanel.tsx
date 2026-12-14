import type { ChatMessage, PresenceUser, ProctorAlertPayload } from '@codesync/shared';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ConnectionStatus } from '../hooks/useRoomRealtime';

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
  connecting: { label: 'Conectando...', dotClass: 'bg-amber-400 animate-pulse' },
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
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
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
    <aside className="flex h-[45vh] w-full flex-col bg-slate-900/70 lg:h-full lg:w-[30%]">
      {topSlot}

      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-white">Chat & Participantes</h2>
          <p className="text-xs text-slate-400">Sala de {creatorEmail}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200">
          <span className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`} />
          {statusMeta.label}
        </span>
      </div>

      <div className="border-b border-slate-800 px-4 py-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Conectados ({participants.length})
        </p>
        {participants.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">Esperando participantes...</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {participants.map((participant) => (
              <span
                key={participant.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 text-xs text-slate-200"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: participant.color }}
                />
                <span className="max-w-[130px] truncate">{participant.email}</span>
                <span className="text-[10px] font-mono text-slate-400">
                  {participant.role === 'INTERVIEWER' ? 'INT' : 'CAN'}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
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
                  className="rounded-xl border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300">Alerta de supervisión</span>
                    <span className="text-[10px] text-amber-400/80 shrink-0">
                      {new Date(alert.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-1 text-amber-100">
                    <span className="font-mono">{alert.userEmail}</span>:{' '}
                    {ALERT_LABELS[alert.reason]}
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
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold truncate" style={{ color: message.sender.color }}>
                    {message.sender.email}
                  </span>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {new Date(message.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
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
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={connectionStatus !== 'connected'}
          placeholder={
            connectionStatus === 'connected' ? 'Escribe un mensaje...' : 'Reconectando al chat...'
          }
          maxLength={2000}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={connectionStatus !== 'connected' || draft.trim().length === 0}
          className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Enviar
        </button>
      </form>

      {footer && <div className="border-t border-slate-800 p-4 space-y-3">{footer}</div>}
    </aside>
  );
}
