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

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    },
  ],
  iceCandidatePoolSize: 10,
};

export interface RemotePeerMedia {
  userId: string;
  email: string;
  role: UserRole;
  color: string;
  stream: MediaStream | null;
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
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
  cameraEnabled: boolean;
  micEnabled: boolean;
  screenSharing: boolean;
  mediaError: string | null;
  clearMediaError: () => void;
  toggleCamera: () => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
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
    if (error.name === 'NotFoundError') {
      return `No se encontró dispositivo disponible para ${actionLabel}.`;
    }
  }
  return `No se pudo iniciar ${actionLabel}.`;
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
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraEnabledRef = useRef(false);
  const micEnabledRef = useRef(false);
  const screenSharingRef = useRef(false);

  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const persistentRemoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteMediaStateRef = useRef<
    Map<string, { cameraEnabled: boolean; micEnabled: boolean; screenSharing: boolean }>
  >(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const pendingNegotiationRef = useRef<Set<string>>(new Set());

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
      const mediaState = remoteMediaStateRef.current.get(participant.id);
      return {
        userId: participant.id,
        email: participant.email,
        role: participant.role,
        color: participant.color,
        stream: remoteStreamsRef.current.get(participant.id) ?? null,
        cameraEnabled: mediaState?.cameraEnabled ?? false,
        micEnabled: mediaState?.micEnabled ?? false,
        screenSharing: mediaState?.screenSharing ?? false,
      };
    });
    setRemotePeers(nextPeers);
  }, [currentUserId]);

  const rebuildRemoteStreamForUser = useCallback(
    (remoteUserId: string) => {
      const persistentStream = persistentRemoteStreamsRef.current.get(remoteUserId);
      if (!persistentStream) {
        remoteStreamsRef.current.delete(remoteUserId);
        rebuildRemotePeers();
        return;
      }

      const liveTracks = persistentStream
        .getTracks()
        .filter((track) => track.readyState === 'live');
      if (liveTracks.length === 0) {
        remoteStreamsRef.current.delete(remoteUserId);
      } else {
        remoteStreamsRef.current.set(remoteUserId, new MediaStream(liveTracks));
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
      ? (cameraStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') ?? null)
      : null;
    const audioStream = audioTrack ? cameraStreamRef.current : null;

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

  const syncTracksOnPeer = useCallback(
    async (pc: RTCPeerConnection): Promise<boolean> => {
      const { audioTrack, audioStream, videoTrack, videoStream } = getDesiredLocalTracks();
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

      return sdpChanged;
    },
    [getDesiredLocalTracks],
  );

  const sendOfferToPeer = useCallback(
    async (remoteUserId: string, pc: RTCPeerConnection) => {
      if (!socket || !roomSlug) {
        return;
      }

      if (makingOfferRef.current.get(remoteUserId) || pc.signalingState !== 'stable') {
        pendingNegotiationRef.current.add(remoteUserId);
        return;
      }

      pendingNegotiationRef.current.delete(remoteUserId);
      makingOfferRef.current.set(remoteUserId, true);

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          socket.emit('webrtc-offer', {
            roomSlug,
            targetUserId: remoteUserId,
            sdp: toWireSdp(pc.localDescription),
          });
        }
      } catch (error: unknown) {
        console.error(
          '[WebRTC]',
          `createOffer/setLocalDescription failed for ${remoteUserId}:`,
          error,
        );
      } finally {
        makingOfferRef.current.set(remoteUserId, false);
      }
    },
    [socket, roomSlug],
  );

  const syncAndRenegotiateAllPeers = useCallback(async () => {
    const entries = Array.from(peerConnectionsRef.current.entries());
    await Promise.all(
      entries.map(async ([remoteUserId, pc]) => {
        const sdpChanged = await syncTracksOnPeer(pc);
        if (sdpChanged) {
          await sendOfferToPeer(remoteUserId, pc);
        }
      }),
    );
  }, [syncTracksOnPeer, sendOfferToPeer]);

  const closePeerConnection = useCallback((remoteUserId: string) => {
    const pc = peerConnectionsRef.current.get(remoteUserId);
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onnegotiationneeded = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peerConnectionsRef.current.delete(remoteUserId);
    }
    pendingCandidatesRef.current.delete(remoteUserId);
    makingOfferRef.current.delete(remoteUserId);
    pendingNegotiationRef.current.delete(remoteUserId);
    persistentRemoteStreamsRef.current.delete(remoteUserId);
    remoteStreamsRef.current.delete(remoteUserId);
  }, []);

  const getOrCreatePeerConnection = useCallback(
    (remoteUserId: string): RTCPeerConnection => {
      const existing = peerConnectionsRef.current.get(remoteUserId);
      if (existing) {
        return existing;
      }

      const pc = new RTCPeerConnection(ICE_CONFIG);
      peerConnectionsRef.current.set(remoteUserId, pc);

      pc.onnegotiationneeded = () => {
        if (makingOfferRef.current.get(remoteUserId) || pc.signalingState !== 'stable') {
          return;
        }
        void sendOfferToPeer(remoteUserId, pc);
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !event.candidate.candidate || !socket || !roomSlug) {
          return;
        }
        const serializedCandidate = event.candidate.toJSON();
        socket.emit('webrtc-ice-candidate', {
          roomSlug,
          targetUserId: remoteUserId,
          candidate: toWireCandidate(serializedCandidate),
        });
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          pc.restartIce();
          if (pc.signalingState === 'stable') {
            void sendOfferToPeer(remoteUserId, pc);
          }
        }
      };

      pc.ontrack = (event) => {
        const remoteStream =
          persistentRemoteStreamsRef.current.get(remoteUserId) ?? new MediaStream();
        persistentRemoteStreamsRef.current.set(remoteUserId, remoteStream);

        const track = event.track;
        if (!remoteStream.getTracks().some((existingTrack) => existingTrack.id === track.id)) {
          remoteStream.addTrack(track);
        }

        track.onunmute = () => {
          rebuildRemoteStreamForUser(remoteUserId);
        };
        track.onmute = () => {
          rebuildRemoteStreamForUser(remoteUserId);
        };
        track.onended = () => {
          remoteStream.removeTrack(track);
          rebuildRemoteStreamForUser(remoteUserId);
        };

        rebuildRemoteStreamForUser(remoteUserId);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          persistentRemoteStreamsRef.current.delete(remoteUserId);
          remoteStreamsRef.current.delete(remoteUserId);
          rebuildRemotePeers();
        }
      };

      return pc;
    },
    [socket, roomSlug, sendOfferToPeer, rebuildRemoteStreamForUser, rebuildRemotePeers],
  );

  const flushPendingCandidates = useCallback(
    async (remoteUserId: string, pc: RTCPeerConnection) => {
      const queued = pendingCandidatesRef.current.get(remoteUserId);
      if (!queued || queued.length === 0) {
        return;
      }
      pendingCandidatesRef.current.delete(remoteUserId);

      for (const candidate of queued) {
        try {
          await pc.addIceCandidate(candidate);
        } catch (error: unknown) {
          console.error('[WebRTC]', 'failed adding queued ICE candidate:', error);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!enabled || !socket || !roomSlug || !currentUserId) {
      return;
    }

    const handleOffer = (payload: {
      roomSlug: string;
      fromUserId: string;
      sdp: WebRtcSessionDescription;
    }): void => {
      if (payload.roomSlug !== roomSlug) {
        return;
      }

      const pc = getOrCreatePeerConnection(payload.fromUserId);
      const polite = currentUserId < payload.fromUserId;
      const isMakingOffer = makingOfferRef.current.get(payload.fromUserId) ?? false;
      const offerCollision = isMakingOffer || pc.signalingState !== 'stable';

      if (!polite && offerCollision) {
        return;
      }

      void (async () => {
        try {
          if (polite && pc.signalingState === 'have-local-offer') {
            await pc.setLocalDescription({ type: 'rollback' });
          }

          await pc.setRemoteDescription(toBrowserSdp(payload.sdp));
          await flushPendingCandidates(payload.fromUserId, pc);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          if (pc.localDescription) {
            socket.emit('webrtc-answer', {
              roomSlug,
              targetUserId: payload.fromUserId,
              sdp: toWireSdp(pc.localDescription),
            });
          }

          const sdpChanged = await syncTracksOnPeer(pc);
          if (sdpChanged || pendingNegotiationRef.current.has(payload.fromUserId)) {
            await sendOfferToPeer(payload.fromUserId, pc);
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
      if (payload.roomSlug !== roomSlug) {
        return;
      }

      const pc = peerConnectionsRef.current.get(payload.fromUserId);
      if (!pc || pc.signalingState !== 'have-local-offer') {
        return;
      }

      void (async () => {
        try {
          await pc.setRemoteDescription(toBrowserSdp(payload.sdp));
          await flushPendingCandidates(payload.fromUserId, pc);

          if (pendingNegotiationRef.current.has(payload.fromUserId)) {
            await sendOfferToPeer(payload.fromUserId, pc);
          }
        } catch (error: unknown) {
          console.error('[WebRTC]', 'error handling answer (setRemoteDescription):', error);
        }
      })();
    };

    const handleIceCandidate = (payload: {
      roomSlug: string;
      fromUserId: string;
      candidate: WebRtcIceCandidate;
    }): void => {
      if (payload.roomSlug !== roomSlug || !payload.candidate.candidate) {
        return;
      }

      const pc = getOrCreatePeerConnection(payload.fromUserId);
      const browserCandidate = toBrowserCandidate(payload.candidate);

      if (!pc.remoteDescription) {
        const queued = pendingCandidatesRef.current.get(payload.fromUserId) ?? [];
        queued.push(browserCandidate);
        pendingCandidatesRef.current.set(payload.fromUserId, queued);
        return;
      }

      void pc.addIceCandidate(browserCandidate).catch((error: unknown) => {
        console.error('[WebRTC]', 'error adding ICE candidate:', error);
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
    getOrCreatePeerConnection,
    flushPendingCandidates,
    syncTracksOnPeer,
    sendOfferToPeer,
    rebuildRemotePeers,
  ]);

  useEffect(() => {
    if (!enabled || !socket || !roomSlug || !currentUserId) {
      return;
    }

    const remoteIds = new Set(participants.filter((p) => p.id !== currentUserId).map((p) => p.id));

    for (const existingId of Array.from(peerConnectionsRef.current.keys())) {
      if (!remoteIds.has(existingId)) {
        closePeerConnection(existingId);
      }
    }

    for (const remoteId of remoteIds) {
      const hadConnection = peerConnectionsRef.current.has(remoteId);
      const pc = getOrCreatePeerConnection(remoteId);
      if (!hadConnection) {
        void (async () => {
          const sdpChanged = await syncTracksOnPeer(pc);
          if (sdpChanged) {
            await sendOfferToPeer(remoteId, pc);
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
    getOrCreatePeerConnection,
    closePeerConnection,
    syncTracksOnPeer,
    sendOfferToPeer,
    emitMediaState,
    rebuildRemotePeers,
  ]);

  const stopAllLocalMedia = useCallback(() => {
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
    cameraEnabledRef.current = false;
    micEnabledRef.current = false;
    screenSharingRef.current = false;
    setLocalCameraStream(null);
    setLocalScreenStream(null);
    setCameraEnabled(false);
    setMicEnabled(false);
    setScreenSharing(false);
  }, []);

  useEffect(() => {
    if (!enabled) {
      stopAllLocalMedia();
      for (const remoteId of Array.from(peerConnectionsRef.current.keys())) {
        closePeerConnection(remoteId);
      }
      remoteMediaStateRef.current.clear();
      setRemotePeers([]);
    }
  }, [enabled, stopAllLocalMedia, closePeerConnection]);

  useEffect(() => {
    const peerConnections = peerConnectionsRef.current;
    const remoteMediaState = remoteMediaStateRef.current;

    return () => {
      stopAllLocalMedia();
      for (const remoteId of Array.from(peerConnections.keys())) {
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
      await syncAndRenegotiateAllPeers();
      emitMediaState();

      if (
        notifyProctor &&
        interviewType === 'PROCTORED_SCREEN' &&
        currentUserRole === 'CANDIDATE'
      ) {
        onProctorAlertRef.current('SCREEN_SHARE_STOPPED');
      }
    },
    [syncAndRenegotiateAllPeers, emitMediaState, interviewType, currentUserRole],
  );

  const ensureCameraStream = useCallback(
    async (wantVideo: boolean, wantAudio: boolean): Promise<boolean> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setMediaError('Tu navegador no soporta captura de cámara o micrófono.');
        return false;
      }

      const existing = cameraStreamRef.current;
      const liveVideo = existing?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;
      const liveAudio = existing?.getAudioTracks().some((t) => t.readyState === 'live') ?? false;

      if (existing && (!wantVideo || liveVideo) && (!wantAudio || liveAudio)) {
        for (const track of existing.getVideoTracks()) {
          track.enabled = wantVideo;
        }
        for (const track of existing.getAudioTracks()) {
          track.enabled = wantAudio;
        }
        return true;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: wantVideo,
          audio: wantAudio,
        });

        if (existing) {
          for (const track of existing.getTracks()) {
            track.stop();
          }
        }

        cameraStreamRef.current = stream;
        setLocalCameraStream(stream);
        return true;
      } catch (error: unknown) {
        setMediaError(formatMediaError(error, wantVideo ? 'la cámara' : 'el micrófono'));
        return false;
      }
    },
    [],
  );

  const toggleCamera = useCallback(async () => {
    setMediaError(null);
    const nextCamera = !cameraEnabledRef.current;

    if (!nextCamera && cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getVideoTracks()) {
        track.stop();
        cameraStreamRef.current.removeTrack(track);
      }
      if (cameraStreamRef.current.getTracks().length === 0) {
        cameraStreamRef.current = null;
        setLocalCameraStream(null);
      } else {
        setLocalCameraStream(new MediaStream(cameraStreamRef.current.getTracks()));
      }
      cameraEnabledRef.current = false;
      setCameraEnabled(false);
      await syncAndRenegotiateAllPeers();
      emitMediaState();
      return;
    }

    const ok = await ensureCameraStream(true, micEnabledRef.current);
    if (!ok) {
      return;
    }
    cameraEnabledRef.current = true;
    setCameraEnabled(true);
    await syncAndRenegotiateAllPeers();
    emitMediaState();
  }, [ensureCameraStream, syncAndRenegotiateAllPeers, emitMediaState]);

  const toggleMic = useCallback(async () => {
    setMediaError(null);
    const nextMic = !micEnabledRef.current;

    if (!nextMic && cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getAudioTracks()) {
        track.stop();
        cameraStreamRef.current.removeTrack(track);
      }
      if (cameraStreamRef.current.getTracks().length === 0) {
        cameraStreamRef.current = null;
        setLocalCameraStream(null);
      } else {
        setLocalCameraStream(new MediaStream(cameraStreamRef.current.getTracks()));
      }
      micEnabledRef.current = false;
      setMicEnabled(false);
      await syncAndRenegotiateAllPeers();
      emitMediaState();
      return;
    }

    const ok = await ensureCameraStream(cameraEnabledRef.current, true);
    if (!ok) {
      return;
    }
    micEnabledRef.current = true;
    setMicEnabled(true);
    await syncAndRenegotiateAllPeers();
    emitMediaState();
  }, [ensureCameraStream, syncAndRenegotiateAllPeers, emitMediaState]);

  const toggleScreenShare = useCallback(async () => {
    setMediaError(null);

    if (screenSharingRef.current) {
      await stopScreenShareInternal(true);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Tu navegador no soporta compartir pantalla.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
      });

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
      await syncAndRenegotiateAllPeers();
      emitMediaState();
    } catch (error: unknown) {
      setMediaError(formatMediaError(error, 'compartir pantalla'));
    }
  }, [stopScreenShareInternal, syncAndRenegotiateAllPeers, emitMediaState]);

  const clearMediaError = useCallback(() => {
    setMediaError(null);
  }, []);

  return {
    localCameraStream,
    localScreenStream,
    remotePeers,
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
