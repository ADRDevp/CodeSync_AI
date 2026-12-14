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

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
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
    ...(candidate.candidate !== undefined ? { candidate: candidate.candidate } : {}),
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
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteMediaStateRef = useRef<
    Map<string, { cameraEnabled: boolean; micEnabled: boolean; screenSharing: boolean }>
  >(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());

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

  const syncTracksOnPeer = useCallback((pc: RTCPeerConnection): boolean => {
    const desiredTracks = new Map<MediaStreamTrack, MediaStream>();

    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        if (track.readyState === 'live') {
          desiredTracks.set(track, cameraStreamRef.current);
        }
      }
    }

    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) {
        if (track.readyState === 'live') {
          desiredTracks.set(track, screenStreamRef.current);
        }
      }
    }

    let changed = false;

    for (const sender of pc.getSenders()) {
      if (sender.track && !desiredTracks.has(sender.track)) {
        pc.removeTrack(sender);
        changed = true;
      }
    }

    const existingTracks = new Set(
      pc
        .getSenders()
        .map((sender) => sender.track)
        .filter((track): track is MediaStreamTrack => track !== null),
    );

    for (const [track, stream] of desiredTracks.entries()) {
      if (!existingTracks.has(track)) {
        pc.addTrack(track, stream);
        changed = true;
      }
    }

    return changed;
  }, []);

  const sendOfferToPeer = useCallback(
    async (remoteUserId: string, pc: RTCPeerConnection) => {
      if (!socket || !roomSlug || makingOfferRef.current.get(remoteUserId)) {
        return;
      }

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
        console.error(`[WebRTC] failed to create offer for ${remoteUserId}:`, error);
      } finally {
        makingOfferRef.current.set(remoteUserId, false);
      }
    },
    [socket, roomSlug],
  );

  const renegotiateAllPeers = useCallback(async () => {
    const entries = Array.from(peerConnectionsRef.current.entries());
    await Promise.all(
      entries.map(async ([remoteUserId, pc]) => {
        const changed = syncTracksOnPeer(pc);
        if (changed || pc.signalingState === 'stable') {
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
      pc.onconnectionstatechange = null;
      pc.close();
      peerConnectionsRef.current.delete(remoteUserId);
    }
    pendingIceRef.current.delete(remoteUserId);
    makingOfferRef.current.delete(remoteUserId);
    remoteStreamsRef.current.delete(remoteUserId);
  }, []);

  const getOrCreatePeerConnection = useCallback(
    (remoteUserId: string): RTCPeerConnection => {
      const existing = peerConnectionsRef.current.get(remoteUserId);
      if (existing) {
        return existing;
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peerConnectionsRef.current.set(remoteUserId, pc);

      syncTracksOnPeer(pc);

      pc.onicecandidate = (event) => {
        if (!event.candidate || !socket || !roomSlug) {
          return;
        }
        socket.emit('webrtc-ice-candidate', {
          roomSlug,
          targetUserId: remoteUserId,
          candidate: toWireCandidate(event.candidate.toJSON()),
        });
      };

      pc.ontrack = (event) => {
        const currentStream = remoteStreamsRef.current.get(remoteUserId) ?? new MediaStream();
        const incomingTracks = event.streams[0]?.getTracks() ?? (event.track ? [event.track] : []);

        for (const track of incomingTracks) {
          const alreadyHasTrack = currentStream.getTracks().some((t) => t.id === track.id);
          if (!alreadyHasTrack) {
            currentStream.addTrack(track);
          }
          track.onended = () => {
            currentStream.removeTrack(track);
            rebuildRemotePeers();
          };
        }

        remoteStreamsRef.current.set(remoteUserId, currentStream);
        rebuildRemotePeers();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          remoteStreamsRef.current.delete(remoteUserId);
          rebuildRemotePeers();
        }
      };

      return pc;
    },
    [socket, roomSlug, syncTracksOnPeer, rebuildRemotePeers],
  );

  const flushPendingIce = useCallback(async (remoteUserId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remoteUserId);
    if (!queued || queued.length === 0) {
      return;
    }
    pendingIceRef.current.delete(remoteUserId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (error: unknown) {
        console.error('[WebRTC] failed adding queued ICE candidate:', error);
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
          await pc.setRemoteDescription(toBrowserSdp(payload.sdp));
          await flushPendingIce(payload.fromUserId, pc);
          syncTracksOnPeer(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            socket.emit('webrtc-answer', {
              roomSlug,
              targetUserId: payload.fromUserId,
              sdp: toWireSdp(pc.localDescription),
            });
          }
        } catch (error: unknown) {
          console.error('[WebRTC] error handling offer:', error);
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
      if (!pc) {
        return;
      }

      void (async () => {
        try {
          await pc.setRemoteDescription(toBrowserSdp(payload.sdp));
          await flushPendingIce(payload.fromUserId, pc);
        } catch (error: unknown) {
          console.error('[WebRTC] error handling answer:', error);
        }
      })();
    };

    const handleIceCandidate = (payload: {
      roomSlug: string;
      fromUserId: string;
      candidate: WebRtcIceCandidate;
    }): void => {
      if (payload.roomSlug !== roomSlug) {
        return;
      }

      const pc = getOrCreatePeerConnection(payload.fromUserId);
      const browserCandidate = toBrowserCandidate(payload.candidate);

      if (!pc.remoteDescription) {
        const queued = pendingIceRef.current.get(payload.fromUserId) ?? [];
        queued.push(browserCandidate);
        pendingIceRef.current.set(payload.fromUserId, queued);
        return;
      }

      void pc.addIceCandidate(browserCandidate).catch((error: unknown) => {
        console.error('[WebRTC] error adding ICE candidate:', error);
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
    flushPendingIce,
    syncTracksOnPeer,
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
      if (!hadConnection && currentUserId < remoteId) {
        void sendOfferToPeer(remoteId, pc);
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
      await renegotiateAllPeers();
      emitMediaState();

      if (
        notifyProctor &&
        interviewType === 'PROCTORED_SCREEN' &&
        currentUserRole === 'CANDIDATE'
      ) {
        onProctorAlertRef.current('SCREEN_SHARE_STOPPED');
      }
    },
    [renegotiateAllPeers, emitMediaState, interviewType, currentUserRole],
  );

  const ensureCameraStream = useCallback(
    async (wantVideo: boolean, wantAudio: boolean): Promise<boolean> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setMediaError('Tu navegador no soporta captura de cámara o micrófono.');
        return false;
      }

      const existing = cameraStreamRef.current;
      const hasVideo = (existing?.getVideoTracks().length ?? 0) > 0;
      const hasAudio = (existing?.getAudioTracks().length ?? 0) > 0;

      if (existing && (!wantVideo || hasVideo) && (!wantAudio || hasAudio)) {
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
      await renegotiateAllPeers();
      emitMediaState();
      return;
    }

    const ok = await ensureCameraStream(true, micEnabledRef.current);
    if (!ok) {
      return;
    }
    cameraEnabledRef.current = true;
    setCameraEnabled(true);
    await renegotiateAllPeers();
    emitMediaState();
  }, [ensureCameraStream, renegotiateAllPeers, emitMediaState]);

  const toggleMic = useCallback(async () => {
    setMediaError(null);
    const nextMic = !micEnabledRef.current;

    if (!nextMic && cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getAudioTracks()) {
        track.enabled = false;
      }
      micEnabledRef.current = false;
      setMicEnabled(false);
      emitMediaState();
      return;
    }

    const ok = await ensureCameraStream(cameraEnabledRef.current, true);
    if (!ok) {
      return;
    }
    micEnabledRef.current = true;
    setMicEnabled(true);
    await renegotiateAllPeers();
    emitMediaState();
  }, [ensureCameraStream, renegotiateAllPeers, emitMediaState]);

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
        audio: false,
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
      await renegotiateAllPeers();
      emitMediaState();
    } catch (error: unknown) {
      setMediaError(formatMediaError(error, 'compartir pantalla'));
    }
  }, [stopScreenShareInternal, renegotiateAllPeers, emitMediaState]);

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
