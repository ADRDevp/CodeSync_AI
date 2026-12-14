import type { InterviewType, UserRole } from '@codesync/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemotePeerMedia } from '../hooks/useWebRTC';

interface MediaElementProps {
  stream: MediaStream | null;
  muted: boolean;
  className: string;
  onAutoplayBlockedChange?: (blocked: boolean) => void;
  externalVideoRef?: { current: HTMLVideoElement | null };
}

function MediaElement({
  stream,
  muted,
  className,
  onAutoplayBlockedChange,
  externalVideoRef,
}: MediaElementProps) {
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const trackSignature = stream
    ? stream
        .getTracks()
        .map((track) => `${track.id}:${track.readyState}:${String(track.muted)}`)
        .join('|')
    : 'none';

  const attemptPlay = useCallback(
    async (videoEl: HTMLVideoElement): Promise<void> => {
      if (!stream) {
        return;
      }

      videoEl.muted = muted;
      try {
        await videoEl.play();
        if (!muted) {
          onAutoplayBlockedChange?.(false);
        }
      } catch {
        if (!muted) {
          videoEl.muted = true;
          onAutoplayBlockedChange?.(true);
          try {
            await videoEl.play();
          } catch {
            // Video remains attached for explicit user gesture
          }
        }
      }
    },
    [stream, muted, onAutoplayBlockedChange],
  );

  useEffect(() => {
    const videoEl = internalVideoRef.current;
    if (!videoEl) {
      return;
    }

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }

    void attemptPlay(videoEl);

    if (!stream) {
      return;
    }

    const handleTrackChange = (): void => {
      void attemptPlay(videoEl);
    };

    stream.addEventListener('addtrack', handleTrackChange);
    stream.addEventListener('removetrack', handleTrackChange);

    return () => {
      stream.removeEventListener('addtrack', handleTrackChange);
      stream.removeEventListener('removetrack', handleTrackChange);
    };
  }, [stream, trackSignature, attemptPlay]);

  return (
    <video
      ref={(node) => {
        internalVideoRef.current = node;
        if (externalVideoRef) {
          externalVideoRef.current = node;
        }
      }}
      autoPlay
      playsInline
      muted={muted}
      onLoadedMetadata={(event) => {
        void attemptPlay(event.currentTarget);
      }}
      className={className}
    />
  );
}

interface MediaTileProps {
  stream: MediaStream | null;
  label: string;
  roleLabel: string;
  muted: boolean;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  onExpand?: () => void;
}

function RemoteMediaTile({
  stream,
  label,
  roleLabel,
  muted,
  cameraEnabled,
  micEnabled,
  screenSharing,
  onExpand,
}: MediaTileProps) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const hasActiveVideoTrack =
    stream !== null &&
    stream.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted);
  const showVideoSurface =
    stream !== null && (hasActiveVideoTrack || cameraEnabled || screenSharing);

  function handleEnableSound(): void {
    const videoEl = videoElRef.current;
    if (!videoEl) {
      return;
    }

    videoEl.muted = false;
    void videoEl
      .play()
      .then(() => {
        setAutoplayBlocked(false);
      })
      .catch(() => {});
  }

  return (
    <div className="relative aspect-video overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      {stream !== null && (
        <MediaElement
          stream={stream}
          muted={muted}
          externalVideoRef={videoElRef}
          onAutoplayBlockedChange={setAutoplayBlocked}
          className={`h-full w-full object-cover ${showVideoSurface ? 'block' : 'hidden'}`}
        />
      )}

      {!showVideoSurface && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-500">
          <span className="text-xs font-medium text-slate-300 truncate max-w-[90%]">{label}</span>
          <span className="text-[10px]">
            {cameraEnabled || screenSharing ? 'Conectando video...' : 'Cámara apagada'}
          </span>
        </div>
      )}

      {!muted && autoplayBlocked && stream !== null && (
        <div className="absolute inset-x-0 top-1.5 z-10 flex justify-center">
          <button
            type="button"
            onClick={handleEnableSound}
            className="rounded-md border border-amber-400/50 bg-slate-950/90 px-2.5 py-1 text-[10px] font-semibold text-amber-200 shadow hover:bg-slate-900"
          >
            Activar sonido
          </button>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-slate-950/90 to-transparent px-2 py-1 text-[10px]">
        <span className="truncate font-medium text-slate-100">
          {label} <span className="text-slate-400">({roleLabel})</span>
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
              className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[9px] font-medium text-slate-200 hover:bg-slate-700"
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
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  mediaError: string | null;
  onClearMediaError: () => void;
  onToggleCamera: () => Promise<void>;
  onToggleMic: () => Promise<void>;
  onToggleScreenShare: () => Promise<void>;
}

export function VideoCallPanel({
  interviewType,
  currentUserEmail,
  currentUserRole,
  isFinished,
  localCameraStream,
  localScreenStream,
  remotePeers,
  cameraEnabled,
  micEnabled,
  screenSharing,
  mediaError,
  onClearMediaError,
  onToggleCamera,
  onToggleMic,
  onToggleScreenShare,
}: VideoCallPanelProps) {
  const [expandedPeer, setExpandedPeer] = useState<{
    label: string;
    stream: MediaStream;
    isLocal: boolean;
  } | null>(null);

  const localPreviewStream = localScreenStream ?? localCameraStream;
  const needsProctoredScreenPrompt =
    interviewType === 'PROCTORED_SCREEN' &&
    currentUserRole === 'CANDIDATE' &&
    !screenSharing &&
    !isFinished;

  return (
    <div className="border-b border-slate-800 bg-slate-950/50 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          {interviewType === 'PROCTORED_SCREEN' ? 'Video & Supervisión' : 'Videollamada WebRTC'}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isFinished}
            onClick={() => void onToggleCamera()}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
              cameraEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {cameraEnabled ? 'Cámara ON' : 'Cámara OFF'}
          </button>
          <button
            type="button"
            disabled={isFinished}
            onClick={() => void onToggleMic()}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
              micEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {micEnabled ? 'Mic ON' : 'Mic OFF'}
          </button>
          <button
            type="button"
            disabled={isFinished}
            onClick={() => void onToggleScreenShare()}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
              screenSharing
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
            }`}
          >
            {screenSharing ? 'Dejar pantalla' : 'Compartir pantalla'}
          </button>
        </div>
      </div>

      {needsProctoredScreenPrompt && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2">
          <span>Esta entrevista requiere compartir tu pantalla.</span>
          <button
            type="button"
            onClick={() => void onToggleScreenShare()}
            className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-slate-950 hover:bg-amber-400 shrink-0"
          >
            Compartir ahora
          </button>
        </div>
      )}

      {mediaError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200 flex items-center justify-between gap-2">
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={onClearMediaError}
            className="text-rose-300 hover:text-white shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <RemoteMediaTile
          stream={localPreviewStream}
          label={currentUserEmail}
          roleLabel="Tú"
          muted
          cameraEnabled={cameraEnabled}
          micEnabled={micEnabled}
          screenSharing={screenSharing}
          {...(localScreenStream
            ? {
                onExpand: () =>
                  setExpandedPeer({
                    label: `${currentUserEmail} (Tu pantalla)`,
                    stream: localScreenStream,
                    isLocal: true,
                  }),
              }
            : {})}
        />

        {remotePeers.map((peer) => (
          <RemoteMediaTile
            key={peer.userId}
            stream={peer.stream}
            label={peer.email}
            roleLabel={peer.role === 'INTERVIEWER' ? 'INT' : 'CAN'}
            muted={false}
            cameraEnabled={peer.cameraEnabled}
            micEnabled={peer.micEnabled}
            screenSharing={peer.screenSharing}
            {...(peer.stream
              ? {
                  onExpand: () =>
                    setExpandedPeer({
                      label: `${peer.email}${peer.screenSharing ? ' (Pantalla)' : ''}`,
                      stream: peer.stream as MediaStream,
                      isLocal: false,
                    }),
                }
              : {})}
          />
        ))}
      </div>

      {expandedPeer && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 backdrop-blur-sm"
          onClick={() => setExpandedPeer(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <span className="text-sm font-semibold text-white">{expandedPeer.label}</span>
              <button
                type="button"
                onClick={() => setExpandedPeer(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Cerrar vista
              </button>
            </div>
            <div className="bg-black flex-1 overflow-hidden flex items-center justify-center">
              <MediaElement
                stream={expandedPeer.stream}
                muted={expandedPeer.isLocal}
                className="max-h-[80vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
