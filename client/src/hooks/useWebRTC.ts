import type {
  InterviewType,
  PresenceUser,
  ProctorAlertReason,
  UserRole,
  WebRtcIceCandidate,
  WebRtcSessionDescription,
} from '@codesync/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomSocket } from '../lib/socket';

function buildIceConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    },
  ];

  const turnUrl = (import.meta.env.VITE_TURN_URL ?? '').trim();
  if (turnUrl.length > 0) {
    const turnUsername = (import.meta.env.VITE_TURN_USERNAME ?? '').trim();
    const turnCredential = (import.meta.env.VITE_TURN_CREDENTIAL ?? '').trim();

    iceServers.push({
      urls: turnUrl,
      ...(turnUsername.length > 0 ? { username: turnUsername } : {}),
      ...(turnCredential.length > 0 ? { credential: turnCredential } : {}),
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 10,
  };
}

export interface RemotePeerMedia {
  userId: string;
  email: string;
  role: UserRole;
  color: string;
  stream: MediaStream | null;
  streamVersion: number;
  connectionState: RTCPeerConnectionState;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
}

interface PeerContext {
  remoteUserId: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingIceCandidates: RTCIceCandidateInit[];
  persistentStream: MediaStream;
  streamVersion: number;
  connectionState: RTCPeerConnectionState;
  needsPostStableNegotiation: boolean;
}

interface UseWebRTCParams {
  enabled: boolean;
  roomSlug: string | undefined;
  socket: RoomSocket | null;
  currentUserId: string | undefined;
  currentUserRole: UserRole | undefined;
  participants: PresenceUser[];
  interviewType: InterviewType;
  onProctorAlert: (reason: ProctorAlertReason) => void;
}

interface UseWebRTCResult {
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remotePeers: RemotePeerMedia[];
  p2pConnectionState: RTCPeerConnectionState;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  mediaError: string | null;
  clearMediaError: () => void;
  toggleCamera: () => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleScreenShare: () => void;
}

function toWireSdp(desc: RTCSessionDescriptionInit): WebRtcSessionDescription {
  return {
    type: desc.type,
    ...(desc.sdp !== undefined ? { sdp: desc.sdp } : {}),
  };
}

function toBrowserSdp(desc: WebRtcSessionDescription): RTCSessionDescriptionInit {
  return {
    type: desc.type,
    ...(desc.sdp !== undefined ? { sdp: desc.sdp } : {}),
  };
}

function toWireCandidate(candidate: RTCIceCandidateInit): WebRtcIceCandidate {
  return {
    candidate: candidate.candidate ?? '',
    ...(candidate.sdpMid !== undefined ? { sdpMid: candidate.sdpMid } : {}),
    ...(candidate.sdpMLineIndex !== undefined ? { sdpMLineIndex: candidate.sdpMLineIndex } : {}),
    ...(candidate.usernameFragment !== undefined
      ? { usernameFragment: candidate.usernameFragment }
      : {}),
  };
}

function toBrowserCandidate(candidate: WebRtcIceCandidate): RTCIceCandidateInit {
  return {
    ...(candidate.candidate !== undefined ? { candidate: candidate.candidate } : {}),
    ...(candidate.sdpMid !== undefined ? { sdpMid: candidate.sdpMid } : {}),
    ...(candidate.sdpMLineIndex !== undefined ? { sdpMLineIndex: candidate.sdpMLineIndex } : {}),
    ...(candidate.usernameFragment !== undefined
      ? { usernameFragment: candidate.usernameFragment }
      : {}),
  };
}

function formatMediaError(error: unknown, actionLabel: string): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return `Permiso denegado para ${actionLabel}. Habilita el acceso en tu navegador.`;
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return `No se encontró ningún dispositivo disponible para ${actionLabel}.`;
    }
    if (
      error.name === 'NotReadableError' ||
      error.name === 'TrackStartError' ||
      error.name === 'AbortError'
    ) {
      return `No se pudo acceder a ${actionLabel}: el dispositivo está ocupado por otra aplicación (p. ej. Chrome o AnyDesk).`;
    }
    if (error.name === 'OverconstrainedError') {
      return `La configuración solicitada para ${actionLabel} no es compatible con tu dispositivo.`;
    }
  }
  return `No se pudo iniciar ${actionLabel}.`;
}

function deriveEffectiveConnectionState(pc: RTCPeerConnection): RTCPeerConnectionState {
  if (
    pc.connectionState === 'connected' ||
    pc.iceConnectionState === 'connected' ||
    pc.iceConnectionState === 'completed'
  ) {
    return 'connected';
  }
  if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
    return 'failed';
  }
  if (pc.connectionState === 'connecting' || pc.iceConnectionState === 'checking') {
    return 'connecting';
  }
  if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
    return 'disconnected';
  }
  if (pc.connectionState === 'closed' || pc.iceConnectionState === 'closed') {
    return 'closed';
  }
  return 'new';
}

function aggregateConnectionState(contexts: Iterable<PeerContext>): RTCPeerConnectionState {
  const states = Array.from(contexts, (ctx) => ctx.connectionState);
  if (states.length === 0) {
    return 'new';
  }
  if (states.some((s) => s === 'failed')) {
    return 'failed';
  }
  if (states.some((s) => s === 'connecting')) {
    return 'connecting';
  }
  if (states.some((s) => s === 'connected')) {
    return 'connected';
  }
  if (states.some((s) => s === 'disconnected')) {
    return 'disconnected';
  }
  if (states.every((s) => s === 'closed')) {
    return 'closed';
  }
  return 'new';
}

export function useWebRTC({
  enabled,
  roomSlug,
  socket,
  currentUserId,
  currentUserRole,
  participants,
  interviewType,
  onProctorAlert,
}: UseWebRTCParams): UseWebRTCResult {
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerMedia[]>([]);
  const [p2pConnectionState, setP2pConnectionState] = useState<RTCPeerConnectionState>('new');
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Completely independent local media streams so camera hardware errors never break mic or screen share
  const micStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const micEnabledRef = useRef(false);
  const cameraEnabledRef = useRef(false);
  const screenSharingRef = useRef(false);

  const peerContextsRef = useRef<Map<string, PeerContext>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteMediaStateRef = useRef<
    Map<string, { cameraEnabled: boolean; micEnabled: boolean; screenSharing: boolean }>
  >(new Map());

  const participantsRef = useRef(participants);
  const onProctorAlertRef = useRef(onProctorAlert);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  useEffect(() => {
    onProctorAlertRef.current = onProctorAlert;
  }, [onProctorAlert]);

  const rebuildRemotePeers = useCallback(() => {
    const remoteParticipants = participantsRef.current.filter((p) => p.id !== currentUserId);
    const nextPeers: RemotePeerMedia[] = remoteParticipants.map((participant) => {
      const ctx = peerContextsRef.current.get(participant.id);
      const mediaState = remoteMediaStateRef.current.get(participant.id);
      return {
        userId: participant.id,
        email: participant.email,
        role: participant.role,
        color: participant.color,
        stream: remoteStreamsRef.current.get(participant.id) ?? null,
        streamVersion: ctx?.streamVersion ?? 0,
        connectionState: ctx?.connectionState ?? 'new',
        cameraEnabled: mediaState?.cameraEnabled ?? false,
        micEnabled: mediaState?.micEnabled ?? false,
        screenSharing: mediaState?.screenSharing ?? false,
      };
    });

    setRemotePeers(nextPeers);
    setP2pConnectionState(aggregateConnectionState(peerContextsRef.current.values()));
  }, [currentUserId]);

  const rebuildRemoteStreamForContext = useCallback(
    (ctx: PeerContext) => {
      ctx.streamVersion += 1;
      const liveTracks = ctx.persistentStream
        .getTracks()
        .filter((track) => track.readyState === 'live');

      if (liveTracks.length === 0) {
        remoteStreamsRef.current.delete(ctx.remoteUserId);
      } else {
        remoteStreamsRef.current.set(ctx.remoteUserId, new MediaStream(liveTracks));
      }

      rebuildRemotePeers();
    },
    [rebuildRemotePeers],
  );

  const emitMediaState = useCallback(() => {
    if (!socket || !roomSlug || !currentUserId) {
      return;
    }
    socket.emit('media-state-change', {
      roomSlug,
      userId: currentUserId,
      cameraEnabled: cameraEnabledRef.current,
      micEnabled: micEnabledRef.current,
      screenSharing: screenSharingRef.current,
    });
  }, [socket, roomSlug, currentUserId]);

  const getDesiredLocalTracks = useCallback((): {
    audioTrack: MediaStreamTrack | null;
    audioStream: MediaStream | null;
    videoTrack: MediaStreamTrack | null;
    videoStream: MediaStream | null;
  } => {
    const audioTrack = micEnabledRef.current
      ? (micStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') ?? null)
      : null;
    const audioStream = audioTrack ? micStreamRef.current : null;

    const screenVideoTrack = screenSharingRef.current
      ? (screenStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') ?? null)
      : null;

    const cameraVideoTrack = cameraEnabledRef.current
      ? (cameraStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') ?? null)
      : null;

    const videoTrack = screenVideoTrack ?? cameraVideoTrack;
    const videoStream = screenVideoTrack
      ? screenStreamRef.current
      : cameraVideoTrack
        ? cameraStreamRef.current
        : null;

    return {
      audioTrack,
      audioStream,
      videoTrack,
      videoStream,
    };
  }, []);

  const negotiatePeer = useCallback(
    async (ctx: PeerContext) => {
      if (!socket || !roomSlug) {
        return;
      }

      if (ctx.makingOffer || ctx.pc.signalingState !== 'stable') {
        ctx.needsPostStableNegotiation = true;
        return;
      }

      ctx.needsPostStableNegotiation = false;
      ctx.makingOffer = true;

      try {
        const offer = await ctx.pc.createOffer();
        if (ctx.pc.signalingState !== 'stable') {
          return;
        }
        await ctx.pc.setLocalDescription(offer);
        if (ctx.pc.localDescription) {
          socket.emit('webrtc-offer', {
            roomSlug,
            targetUserId: ctx.remoteUserId,
            sdp: toWireSdp(ctx.pc.localDescription),
          });
        }
      } catch (error: unknown) {
        console.error('[WebRTC]', `negotiation failed for peer ${ctx.remoteUserId}:`, error);
      } finally {
        ctx.makingOffer = false;
      }
    },
    [socket, roomSlug],
  );

  const syncTracksOnPeer = useCallback(
    async (ctx: PeerContext): Promise<boolean> => {
      const { audioTrack, audioStream, videoTrack, videoStream } = getDesiredLocalTracks();
      const { pc } = ctx;
      let sdpChanged = false;

      const senders = pc.getSenders();
      const activeAudioSender = senders.find((sender) => sender.track?.kind === 'audio');
      const activeVideoSender = senders.find((sender) => sender.track?.kind === 'video');

      if (audioTrack && audioStream) {
        if (activeAudioSender) {
          if (activeAudioSender.track !== audioTrack) {
            await activeAudioSender.replaceTrack(audioTrack);
          }
        } else {
          pc.addTrack(audioTrack, audioStream);
          sdpChanged = true;
        }
      } else if (activeAudioSender) {
        pc.removeTrack(activeAudioSender);
        sdpChanged = true;
      }

      if (videoTrack && videoStream) {
        if (activeVideoSender) {
          if (activeVideoSender.track !== videoTrack) {
            await activeVideoSender.replaceTrack(videoTrack);
          }
        } else {
          pc.addTrack(videoTrack, videoStream);
          sdpChanged = true;
        }
      } else if (activeVideoSender) {
        pc.removeTrack(activeVideoSender);
        sdpChanged = true;
      }

      if (sdpChanged && pc.signalingState !== 'stable') {
        ctx.needsPostStableNegotiation = true;
      }

      return sdpChanged;
    },
    [getDesiredLocalTracks],
  );

  const syncTracksAcrossAllPeers = useCallback(async () => {
    const contexts = Array.from(peerContextsRef.current.values());
    await Promise.all(
      contexts.map(async (ctx) => {
        try {
          const sdpChanged = await syncTracksOnPeer(ctx);
          if (sdpChanged) {
            await negotiatePeer(ctx);
          }
        } catch (error: unknown) {
          console.error('[WebRTC]', `syncTracks failed for ${ctx.remoteUserId}:`, error);
        }
      }),
    );
  }, [syncTracksOnPeer, negotiatePeer]);

  const closePeerConnection = useCallback((remoteUserId: string) => {
    const ctx = peerContextsRef.current.get(remoteUserId);
    if (ctx) {
      ctx.pc.ontrack = null;
      ctx.pc.onicecandidate = null;
      ctx.pc.oniceconnectionstatechange = null;
      ctx.pc.onnegotiationneeded = null;
      ctx.pc.onconnectionstatechange = null;
      ctx.pc.close();
      peerContextsRef.current.delete(remoteUserId);
    }
    remoteStreamsRef.current.delete(remoteUserId);
    setP2pConnectionState(aggregateConnectionState(peerContextsRef.current.values()));
  }, []);

  const getOrCreatePeerContext = useCallback(
    (remoteUserId: string): PeerContext => {
      const existing = peerContextsRef.current.get(remoteUserId);
      if (existing) {
        return existing;
      }

      const pc = new RTCPeerConnection(buildIceConfig());
      const polite = currentUserId !== undefined && currentUserId < remoteUserId;

      const ctx: PeerContext = {
        remoteUserId,
        pc,
        polite,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingIceCandidates: [],
        persistentStream: new MediaStream(),
        streamVersion: 0,
        connectionState: 'new',
        needsPostStableNegotiation: false,
      };

      peerContextsRef.current.set(remoteUserId, ctx);

      const updateConnectionState = (): void => {
        const nextState = deriveEffectiveConnectionState(pc);
        ctx.connectionState = nextState;
        if (nextState === 'failed' || nextState === 'closed') {
          for (const track of ctx.persistentStream.getTracks()) {
            ctx.persistentStream.removeTrack(track);
          }
          remoteStreamsRef.current.delete(remoteUserId);
        }
        rebuildRemotePeers();
      };

      pc.onnegotiationneeded = () => {
        void negotiatePeer(ctx);
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !event.candidate.candidate || !socket || !roomSlug) {
          return;
        }
        socket.emit('webrtc-ice-candidate', {
          roomSlug,
          targetUserId: remoteUserId,
          candidate: toWireCandidate(event.candidate.toJSON()),
        });
      };

      pc.oniceconnectionstatechange = () => {
        updateConnectionState();
        if (pc.iceConnectionState === 'failed') {
          pc.restartIce();
          if (pc.signalingState === 'stable') {
            void negotiatePeer(ctx);
          } else {
            ctx.needsPostStableNegotiation = true;
          }
        }
      };

      pc.onconnectionstatechange = () => {
        updateConnectionState();
      };

      pc.ontrack = (event) => {
        const track = event.track;
        if (
          !ctx.persistentStream.getTracks().some((existingTrack) => existingTrack.id === track.id)
        ) {
          ctx.persistentStream.addTrack(track);
        }

        track.onunmute = () => {
          rebuildRemoteStreamForContext(ctx);
        };
        track.onmute = () => {
          rebuildRemoteStreamForContext(ctx);
        };
        track.onended = () => {
          ctx.persistentStream.removeTrack(track);
          rebuildRemoteStreamForContext(ctx);
        };

        rebuildRemoteStreamForContext(ctx);
      };

      return ctx;
    },
    [
      currentUserId,
      socket,
      roomSlug,
      negotiatePeer,
      rebuildRemoteStreamForContext,
      rebuildRemotePeers,
    ],
  );

  const flushPendingCandidates = useCallback(async (ctx: PeerContext) => {
    if (ctx.pendingIceCandidates.length === 0) {
      return;
    }

    const queued = ctx.pendingIceCandidates.splice(0, ctx.pendingIceCandidates.length);
    for (const candidate of queued) {
      try {
        await ctx.pc.addIceCandidate(candidate);
      } catch (error: unknown) {
        if (!ctx.ignoreOffer) {
          console.error('[WebRTC]', 'failed adding queued ICE candidate:', error);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled || !socket || !roomSlug || !currentUserId) {
      return;
    }

    const handleOffer = (payload: {
      roomSlug: string;
      fromUserId: string;
      sdp: WebRtcSessionDescription;
    }): void => {
      if (payload.roomSlug !== roomSlug || payload.fromUserId === currentUserId) {
        return;
      }

      const ctx = getOrCreatePeerContext(payload.fromUserId);

      void (async () => {
        try {
          const readyForOffer =
            !ctx.makingOffer &&
            (ctx.pc.signalingState === 'stable' || ctx.isSettingRemoteAnswerPending);
          const offerCollision = !readyForOffer;

          ctx.ignoreOffer = !ctx.polite && offerCollision;
          if (ctx.ignoreOffer) {
            return;
          }

          if (offerCollision && ctx.pc.signalingState === 'have-local-offer') {
            await ctx.pc.setLocalDescription({ type: 'rollback' });
          }

          await ctx.pc.setRemoteDescription(toBrowserSdp(payload.sdp));
          await flushPendingCandidates(ctx);

          const answer = await ctx.pc.createAnswer();
          await ctx.pc.setLocalDescription(answer);

          if (ctx.pc.localDescription) {
            socket.emit('webrtc-answer', {
              roomSlug,
              targetUserId: payload.fromUserId,
              sdp: toWireSdp(ctx.pc.localDescription),
            });
          }

          const sdpChanged = await syncTracksOnPeer(ctx);
          if (
            (sdpChanged || ctx.needsPostStableNegotiation) &&
            ctx.pc.signalingState === 'stable'
          ) {
            await negotiatePeer(ctx);
          }
        } catch (error: unknown) {
          console.error(
            '[WebRTC]',
            'error handling offer (setRemoteDescription/createAnswer):',
            error,
          );
        }
      })();
    };

    const handleAnswer = (payload: {
      roomSlug: string;
      fromUserId: string;
      sdp: WebRtcSessionDescription;
    }): void => {
      if (payload.roomSlug !== roomSlug || payload.fromUserId === currentUserId) {
        return;
      }

      const ctx = peerContextsRef.current.get(payload.fromUserId);
      if (!ctx || ctx.pc.signalingState !== 'have-local-offer') {
        return;
      }

      void (async () => {
        ctx.isSettingRemoteAnswerPending = true;
        try {
          await ctx.pc.setRemoteDescription(toBrowserSdp(payload.sdp));
        } catch (error: unknown) {
          console.error('[WebRTC]', 'error handling answer (setRemoteDescription):', error);
          return;
        } finally {
          ctx.isSettingRemoteAnswerPending = false;
        }

        await flushPendingCandidates(ctx);

        if (ctx.needsPostStableNegotiation && ctx.pc.signalingState === 'stable') {
          await negotiatePeer(ctx);
        }
      })();
    };

    const handleIceCandidate = (payload: {
      roomSlug: string;
      fromUserId: string;
      candidate: WebRtcIceCandidate;
    }): void => {
      if (
        payload.roomSlug !== roomSlug ||
        payload.fromUserId === currentUserId ||
        !payload.candidate.candidate
      ) {
        return;
      }

      const ctx = getOrCreatePeerContext(payload.fromUserId);
      if (ctx.ignoreOffer) {
        return;
      }

      const browserCandidate = toBrowserCandidate(payload.candidate);
      if (!ctx.pc.remoteDescription) {
        ctx.pendingIceCandidates.push(browserCandidate);
        return;
      }

      void ctx.pc.addIceCandidate(browserCandidate).catch((error: unknown) => {
        if (!ctx.ignoreOffer) {
          console.error('[WebRTC]', 'error adding ICE candidate:', error);
        }
      });
    };

    const handleMediaStateChange = (payload: {
      roomSlug: string;
      userId: string;
      cameraEnabled: boolean;
      micEnabled: boolean;
      screenSharing: boolean;
    }): void => {
      if (payload.roomSlug !== roomSlug || payload.userId === currentUserId) {
        return;
      }

      remoteMediaStateRef.current.set(payload.userId, {
        cameraEnabled: payload.cameraEnabled,
        micEnabled: payload.micEnabled,
        screenSharing: payload.screenSharing,
      });
      rebuildRemotePeers();
    };

    socket.on('webrtc-offer', handleOffer);
    socket.on('webrtc-answer', handleAnswer);
    socket.on('webrtc-ice-candidate', handleIceCandidate);
    socket.on('media-state-change', handleMediaStateChange);

    return () => {
      socket.off('webrtc-offer', handleOffer);
      socket.off('webrtc-answer', handleAnswer);
      socket.off('webrtc-ice-candidate', handleIceCandidate);
      socket.off('media-state-change', handleMediaStateChange);
    };
  }, [
    enabled,
    socket,
    roomSlug,
    currentUserId,
    getOrCreatePeerContext,
    flushPendingCandidates,
    syncTracksOnPeer,
    negotiatePeer,
    rebuildRemotePeers,
  ]);

  useEffect(() => {
    if (!enabled || !socket || !roomSlug || !currentUserId) {
      return;
    }

    const remoteIds = new Set(participants.filter((p) => p.id !== currentUserId).map((p) => p.id));

    for (const existingId of Array.from(peerContextsRef.current.keys())) {
      if (!remoteIds.has(existingId)) {
        closePeerConnection(existingId);
      }
    }

    for (const remoteId of remoteIds) {
      const hadConnection = peerContextsRef.current.has(remoteId);
      const ctx = getOrCreatePeerContext(remoteId);
      if (!hadConnection) {
        void (async () => {
          const sdpChanged = await syncTracksOnPeer(ctx);
          if (sdpChanged) {
            await negotiatePeer(ctx);
          }
        })();
      }
    }

    emitMediaState();
    rebuildRemotePeers();
  }, [
    enabled,
    socket,
    roomSlug,
    currentUserId,
    participants,
    getOrCreatePeerContext,
    closePeerConnection,
    syncTracksOnPeer,
    negotiatePeer,
    emitMediaState,
    rebuildRemotePeers,
  ]);

  const stopAllLocalMedia = useCallback(() => {
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        track.stop();
      }
      cameraStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      screenStreamRef.current = null;
    }

    micEnabledRef.current = false;
    cameraEnabledRef.current = false;
    screenSharingRef.current = false;
    setLocalCameraStream(null);
    setLocalScreenStream(null);
    setMicEnabled(false);
    setCameraEnabled(false);
    setScreenSharing(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      stopAllLocalMedia();
      for (const remoteId of Array.from(peerContextsRef.current.keys())) {
        closePeerConnection(remoteId);
      }
      remoteMediaStateRef.current.clear();
      setRemotePeers([]);
      setP2pConnectionState('new');
    }
  }, [enabled, stopAllLocalMedia, closePeerConnection]);

  useEffect(() => {
    const peerContexts = peerContextsRef.current;
    const remoteMediaState = remoteMediaStateRef.current;

    return () => {
      stopAllLocalMedia();
      for (const remoteId of Array.from(peerContexts.keys())) {
        closePeerConnection(remoteId);
      }
      remoteMediaState.clear();
    };
  }, [stopAllLocalMedia, closePeerConnection]);

  const stopScreenShareInternal = useCallback(
    async (notifyProctor: boolean) => {
      if (screenStreamRef.current) {
        for (const track of screenStreamRef.current.getTracks()) {
          track.onended = null;
          track.stop();
        }
        screenStreamRef.current = null;
      }
      screenSharingRef.current = false;
      setLocalScreenStream(null);
      setScreenSharing(false);
      await syncTracksAcrossAllPeers();
      emitMediaState();

      if (
        notifyProctor &&
        interviewType === 'PROCTORED_SCREEN' &&
        currentUserRole === 'CANDIDATE'
      ) {
        onProctorAlertRef.current('SCREEN_SHARE_STOPPED');
      }
    },
    [syncTracksAcrossAllPeers, emitMediaState, interviewType, currentUserRole],
  );

  const toggleMic = useCallback(async () => {
    setMediaError(null);

    if (micEnabledRef.current) {
      if (micStreamRef.current) {
        for (const track of micStreamRef.current.getTracks()) {
          track.stop();
        }
        micStreamRef.current = null;
      }
      micEnabledRef.current = false;
      setMicEnabled(false);
      await syncTracksAcrossAllPeers();
      emitMediaState();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaError('Tu navegador no soporta captura de micrófono.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      micEnabledRef.current = true;
      setMicEnabled(true);
      await syncTracksAcrossAllPeers();
      emitMediaState();
    } catch (error: unknown) {
      console.error('[WebRTC]', 'getUserMedia({ audio: true }) failed:', error);
      setMediaError(formatMediaError(error, 'el micrófono'));
    }
  }, [syncTracksAcrossAllPeers, emitMediaState]);

  const toggleCamera = useCallback(async () => {
    setMediaError(null);

    if (cameraEnabledRef.current) {
      if (cameraStreamRef.current) {
        for (const track of cameraStreamRef.current.getTracks()) {
          track.stop();
        }
        cameraStreamRef.current = null;
      }
      cameraEnabledRef.current = false;
      setLocalCameraStream(null);
      setCameraEnabled(false);
      await syncTracksAcrossAllPeers();
      emitMediaState();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaError('Tu navegador no soporta captura de cámara.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      cameraStreamRef.current = stream;
      cameraEnabledRef.current = true;
      setLocalCameraStream(stream);
      setCameraEnabled(true);
      await syncTracksAcrossAllPeers();
      emitMediaState();
    } catch (error: unknown) {
      console.error('[WebRTC]', 'getUserMedia({ video: true }) failed:', error);
      setMediaError(formatMediaError(error, 'la cámara'));
    }
  }, [syncTracksAcrossAllPeers, emitMediaState]);

  const toggleScreenShare = useCallback(() => {
    if (screenSharingRef.current) {
      setMediaError(null);
      void stopScreenShareInternal(true);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Tu navegador no soporta compartir pantalla.');
      return;
    }

    // MUST be the first synchronous call inside the click handler to preserve Firefox transient user activation
    const displayMediaPromise = navigator.mediaDevices.getDisplayMedia({ video: true });
    setMediaError(null);

    void displayMediaPromise
      .then(async (stream) => {
        const primaryVideoTrack = stream.getVideoTracks()[0];
        if (primaryVideoTrack) {
          primaryVideoTrack.onended = () => {
            void stopScreenShareInternal(true);
          };
        }

        screenStreamRef.current = stream;
        screenSharingRef.current = true;
        setLocalScreenStream(stream);
        setScreenSharing(true);
        await syncTracksAcrossAllPeers();
        emitMediaState();
      })
      .catch((error: unknown) => {
        console.error('[WebRTC]', 'getDisplayMedia({ video: true }) failed:', error);
        setMediaError(formatMediaError(error, 'compartir pantalla'));
      });
  }, [stopScreenShareInternal, syncTracksAcrossAllPeers, emitMediaState]);

  const clearMediaError = useCallback(() => {
    setMediaError(null);
  }, []);

  return {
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
  };
}
