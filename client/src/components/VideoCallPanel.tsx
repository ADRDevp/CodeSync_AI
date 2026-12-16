import type { InterviewType, UserRole } from '@codesync/shared';
import { useEffect, useRef, useState } from 'react';
import type { RemotePeerMedia } from '../hooks/useWebRTC';

const P2P_STATE_STYLES: Record<RTCPeerConnectionState, { label: string; dotClass: string }> = {
  new: { label: 'P2P: new', dotClass: 'bg-slate-400' },
  connecting: { label: 'P2P: connecting', dotClass: 'bg-amber-400 motion-safe:animate-pulse' },
  connected: { label: 'P2P: connected', dotClass: 'bg-emerald-400' },
  disconnected: { label: 'P2P: disconnected', dotClass: 'bg-amber-500' },
  failed: { label: 'P2P: failed', dotClass: 'bg-rose-500' },
  closed: { label: 'P2P: closed', dotClass: 'bg-slate-600' },
};

interface VideoSurfaceProps {
  stream: MediaStream | null;
  streamVersion: number;
  ariaLabel: string;
  className: string;
}

/**
 * Always-muted video element dedicated exclusively to video tracks so Firefox
 * never freezes video frames due to audio autoplay restrictions.
 */
function VideoSurface({ stream, streamVersion, ariaLabel, className }: VideoSurfaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoSignature =
    stream
      ?.getVideoTracks()
      .map((t) => `${t.id}:${t.readyState}:${String(t.muted)}`)
      .join(',') ?? 'none';

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    const attachVideoTracks = (): void => {
      const liveVideoTracks =
        stream?.getVideoTracks().filter((track) => track.readyState === 'live') ?? [];

      videoEl.srcObject = null;
      if (liveVideoTracks.length === 0) {
        return;
      }

      videoEl.srcObject = new MediaStream(liveVideoTracks);
      videoEl.muted = true;
      void videoEl.play().catch(() => {});
    };

    attachVideoTracks();

    if (!stream) {
      return;
    }

    const handleTrackMutation = (): void => {
      attachVideoTracks();
    };

    stream.addEventListener('addtrack', handleTrackMutation);
    stream.addEventListener('removetrack', handleTrackMutation);

    return () => {
      stream.removeEventListener('addtrack', handleTrackMutation);
      stream.removeEventListener('removetrack', handleTrackMutation);
      videoEl.srcObject = null;
    };
  }, [stream, streamVersion, videoSignature]);

  return (
    <video
      ref={videoRef}
      aria-label={ariaLabel}
      autoPlay
      playsInline
      muted
      onLoadedMetadata={(event) => {
        void event.currentTarget.play().catch(() => {});
      }}
      className={className}
    />
  );
}

interface RemoteAudioElementProps {
  stream: MediaStream | null;
  streamVersion: number;
  audioRef: { current: HTMLAudioElement | null };
  onAudioBlockedChange: (blocked: boolean) => void;
}

/**
 * Dedicated audio element for remote peer voice so audio playback is decoupled
 * from video rendering and safely handles Firefox NotAllowedError autoplay policy.
 */
function RemoteAudioElement({
  stream,
  streamVersion,
  audioRef,
  onAudioBlockedChange,
}: RemoteAudioElementProps) {
  const audioSignature =
    stream
      ?.getAudioTracks()
      .map((t) => `${t.id}:${t.readyState}:${String(t.muted)}`)
      .join(',') ?? 'none';

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) {
      return;
    }

    const attachAudioTracks = (): void => {
      const liveAudioTracks =
        stream?.getAudioTracks().filter((track) => track.readyState === 'live') ?? [];

      audioEl.srcObject = null;
      if (liveAudioTracks.length === 0) {
        onAudioBlockedChange(false);
        return;
      }

      audioEl.srcObject = new MediaStream(liveAudioTracks);
      audioEl.muted = false;
      void audioEl
        .play()
        .then(() => {
          onAudioBlockedChange(false);
        })
        .catch(() => {
          onAudioBlockedChange(true);
        });
    };

    attachAudioTracks();

    if (!stream) {
      return;
    }

    const handleTrackMutation = (): void => {
      attachAudioTracks();
    };

    stream.addEventListener('addtrack', handleTrackMutation);
    stream.addEventListener('removetrack', handleTrackMutation);

    return () => {
      stream.removeEventListener('addtrack', handleTrackMutation);
      stream.removeEventListener('removetrack', handleTrackMutation);
      audioEl.srcObject = null;
    };
  }, [stream, streamVersion, audioSignature, audioRef, onAudioBlockedChange]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

interface MediaTileProps {
  stream: MediaStream | null;
  streamVersion: number;
  label: string;
  roleLabel: string;
  isLocal: boolean;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  onExpand?: () => void;
}

function RemoteMediaTile({
  stream,
  streamVersion,
  label,
  roleLabel,
  isLocal,
  cameraEnabled,
  micEnabled,
  screenSharing,
  onExpand,
}: MediaTileProps) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const hasLiveVideoTrack =
    stream !== null &&
    stream.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted);
  const hasLiveAudioTrack =
    stream !== null && stream.getAudioTracks().some((track) => track.readyState === 'live');
  const showVideoSurface = stream !== null && (hasLiveVideoTrack || cameraEnabled || screenSharing);

  function handleActivateAudio(): void {
    const audioEl = audioElRef.current;
    if (!audioEl) {
      return;
    }

    audioEl.muted = false;
    void audioEl
      .play()
      .then(() => {
        setAudioBlocked(false);
      })
      .catch(() => {});
  }

  return (
    <div className="relative aspect-video overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      {stream !== null && showVideoSurface && (
        <VideoSurface
          stream={stream}
          streamVersion={streamVersion}
          ariaLabel={screenSharing ? `Pantalla compartida de ${label}` : `Cámara de ${label}`}
          className="h-full w-full object-cover"
        />
      )}

      {!isLocal && stream !== null && hasLiveAudioTrack && (
        <RemoteAudioElement
          stream={stream}
          streamVersion={streamVersion}
          audioRef={audioElRef}
          onAudioBlockedChange={setAudioBlocked}
        />
      )}

      {!showVideoSurface && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-slate-500">
          <span translate="no" className="text-xs font-medium text-slate-300 truncate max-w-[90%]">
            {label}
          </span>
          <span className="text-[10px]">
            {cameraEnabled || screenSharing ? 'Conectando video…' : 'Cámara apagada'}
          </span>
        </div>
      )}

      {!isLocal && audioBlocked && hasLiveAudioTrack && (
        <div className="absolute inset-x-0 top-1.5 z-10 flex justify-center">
          <button
            type="button"
            onClick={handleActivateAudio}
            aria-label={`Activar audio de ${label}`}
            className="rounded-md border border-amber-400/50 bg-slate-950/90 px-2.5 py-1 text-[10px] font-semibold text-amber-200 shadow transition-colors hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            Activar audio
          </button>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-slate-950/90 to-transparent px-2 py-1 text-[10px]">
        <span className="min-w-0 truncate font-medium text-slate-100">
          <span translate="no">{label}</span>{' '}
          <span translate="no" className="text-slate-400">
            ({roleLabel})
          </span>
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {screenSharing && (
            <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold text-amber-300">
              Pantalla
            </span>
          )}
          <span
            className={`rounded px-1 py-0.5 text-[9px] font-semibold ${
              micEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            {micEnabled ? 'Mic' : 'Mute'}
          </span>
          {onExpand && showVideoSurface && (
            <button
              type="button"
              onClick={onExpand}
              aria-label={`Ampliar video de ${label}`}
              className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[9px] font-medium text-slate-200 transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              Ampliar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface VideoCallPanelProps {
  interviewType: InterviewType;
  currentUserEmail: string;
  currentUserRole: UserRole | undefined;
  isFinished: boolean;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remotePeers: RemotePeerMedia[];
  p2pConnectionState: RTCPeerConnectionState;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  mediaError: string | null;
  onClearMediaError: () => void;
  onToggleCamera: () => Promise<void>;
  onToggleMic: () => Promise<void>;
  onToggleScreenShare: () => void;
}

export function VideoCallPanel({
  interviewType,
  currentUserEmail,
  currentUserRole,
  isFinished,
  localCameraStream,
  localScreenStream,
  remotePeers,
  p2pConnectionState,
  cameraEnabled,
  micEnabled,
  screenSharing,
  mediaError,
  onClearMediaError,
  onToggleCamera,
  onToggleMic,
  onToggleScreenShare,
}: VideoCallPanelProps) {
  const [expandedTarget, setExpandedTarget] = useState<
    { kind: 'local' } | { kind: 'remote'; userId: string } | null
  >(null);
  const expandedCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  const localPreviewStream = localScreenStream ?? localCameraStream;
  const expandedPeer =
    expandedTarget?.kind === 'local' && localScreenStream
      ? {
          label: `${currentUserEmail} (Tu pantalla)`,
          stream: localScreenStream,
          streamVersion: 2,
        }
      : expandedTarget?.kind === 'remote'
        ? (() => {
            const found = remotePeers.find((peer) => peer.userId === expandedTarget.userId);
            if (!found?.stream) {
              return null;
            }
            return {
              label: `${found.email}${found.screenSharing ? ' (Pantalla)' : ''}`,
              stream: found.stream,
              streamVersion: found.streamVersion,
            };
          })()
        : null;

  const isExpandedOpen = expandedPeer !== null;

  useEffect(() => {
    if (!isExpandedOpen) {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    expandedCloseBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setExpandedTarget(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [isExpandedOpen]);

  const needsProctoredScreenPrompt =
    interviewType === 'PROCTORED_SCREEN' &&
    currentUserRole === 'CANDIDATE' &&
    !screenSharing &&
    !isFinished;

  const p2pBadge = P2P_STATE_STYLES[p2pConnectionState];

  return (
    <section
      aria-labelledby="videocall-heading"
      className="border-b border-slate-800 bg-slate-950/50 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2
            id="videocall-heading"
            className="text-[11px] font-semibold uppercase tracking-wider text-slate-300"
          >
            {interviewType === 'PROCTORED_SCREEN' ? 'Video & Supervisión' : 'Videollamada WebRTC'}
          </h2>
          <span
            role="status"
            aria-live="polite"
            translate="no"
            className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] font-mono text-slate-300"
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${p2pBadge.dotClass}`} />
            {p2pBadge.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isFinished}
            aria-pressed={cameraEnabled}
            aria-label={cameraEnabled ? 'Apagar cámara' : 'Encender cámara'}
            onClick={() => void onToggleCamera()}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 ${
              cameraEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {cameraEnabled ? 'Cámara ON' : 'Cámara OFF'}
          </button>
          <button
            type="button"
            disabled={isFinished}
            aria-pressed={micEnabled}
            aria-label={micEnabled ? 'Silenciar micrófono' : 'Activar micrófono'}
            onClick={() => void onToggleMic()}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 ${
              micEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {micEnabled ? 'Mic ON' : 'Mic OFF'}
          </button>
          <button
            type="button"
            disabled={isFinished}
            aria-pressed={screenSharing}
            aria-label={screenSharing ? 'Dejar de compartir pantalla' : 'Compartir pantalla'}
            onClick={onToggleScreenShare}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50 ${
              screenSharing
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {screenSharing ? 'Dejar pantalla' : 'Compartir pantalla'}
          </button>
        </div>
      </div>

      {needsProctoredScreenPrompt && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2"
        >
          <span>Esta entrevista requiere compartir tu pantalla.</span>
          <button
            type="button"
            onClick={onToggleScreenShare}
            className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-slate-950 transition-colors hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 shrink-0"
          >
            Compartir ahora
          </button>
        </div>
      )}

      {mediaError && (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={onClearMediaError}
            className="rounded px-1.5 py-0.5 text-rose-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <RemoteMediaTile
          stream={localPreviewStream}
          streamVersion={localScreenStream ? 2 : localCameraStream ? 1 : 0}
          label={currentUserEmail}
          roleLabel="Tú"
          isLocal
          cameraEnabled={cameraEnabled}
          micEnabled={micEnabled}
          screenSharing={screenSharing}
          {...(localScreenStream
            ? {
                onExpand: () => setExpandedTarget({ kind: 'local' }),
              }
            : {})}
        />

        {remotePeers.map((peer) => (
          <RemoteMediaTile
            key={peer.userId}
            stream={peer.stream}
            streamVersion={peer.streamVersion}
            label={peer.email}
            roleLabel={peer.role === 'INTERVIEWER' ? 'INT' : 'CAN'}
            isLocal={false}
            cameraEnabled={peer.cameraEnabled}
            micEnabled={peer.micEnabled}
            screenSharing={peer.screenSharing}
            {...(peer.stream
              ? {
                  onExpand: () => setExpandedTarget({ kind: 'remote', userId: peer.userId }),
                }
              : {})}
          />
        ))}
      </div>

      {expandedPeer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="expanded-media-title"
          className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-slate-950/90 p-6 backdrop-blur-sm"
          onClick={() => setExpandedTarget(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden overscroll-contain rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-3">
              <h3
                id="expanded-media-title"
                translate="no"
                className="min-w-0 truncate text-sm font-semibold text-white"
              >
                {expandedPeer.label}
              </h3>
              <button
                ref={expandedCloseBtnRef}
                type="button"
                onClick={() => setExpandedTarget(null)}
                className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Cerrar vista
              </button>
            </div>
            <div className="bg-black flex-1 overflow-hidden flex items-center justify-center">
              <VideoSurface
                stream={expandedPeer.stream}
                streamVersion={expandedPeer.streamVersion}
                ariaLabel={`Vista ampliada de ${expandedPeer.label}`}
                className="max-h-[80vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
