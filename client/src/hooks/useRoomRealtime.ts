import type {
  ChatMessage,
  PresenceUser,
  ProctorAlertPayload,
  ProctorAlertReason,
  RoomStatus,
  SocketErrorPayload,
  SupportedLanguage,
  UserDTO,
} from '@codesync/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { createRoomSocket, type RoomSocket } from '../lib/socket';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface RealtimeSession {
  ydoc: Y.Doc;
  awareness: Awareness;
}

interface UseRoomRealtimeParams {
  slug: string | undefined;
  token: string | null;
  user: UserDTO | null;
  onLanguageChange: (language: SupportedLanguage) => void;
  onRoomFinished: (status: RoomStatus) => void;
  onSocketError?: (error: SocketErrorPayload) => void;
}

interface UseRoomRealtimeResult {
  session: RealtimeSession | null;
  socket: RoomSocket | null;
  participants: PresenceUser[];
  messages: ChatMessage[];
  proctorAlerts: ProctorAlertPayload[];
  connectionStatus: ConnectionStatus;
  synced: boolean;
  sendChatMessage: (content: string) => void;
  emitLanguageChange: (language: SupportedLanguage) => void;
  emitProctorAlert: (reason: ProctorAlertReason) => void;
}

const REMOTE_ORIGIN = 'remote-socket';

function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value) && value.every((item): item is number => typeof item === 'number')) {
    return Uint8Array.from(value);
  }
  return null;
}

export function useRoomRealtime({
  slug,
  token,
  user,
  onLanguageChange,
  onRoomFinished,
  onSocketError,
}: UseRoomRealtimeParams): UseRoomRealtimeResult {
  const [session, setSession] = useState<RealtimeSession | null>(null);
  const [socketState, setSocketState] = useState<RoomSocket | null>(null);
  const [participants, setParticipants] = useState<PresenceUser[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proctorAlerts, setProctorAlerts] = useState<ProctorAlertPayload[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [synced, setSynced] = useState(false);

  const socketRef = useRef<RoomSocket | null>(null);
  const joinedRef = useRef(false);

  const onLanguageChangeRef = useRef(onLanguageChange);
  const onRoomFinishedRef = useRef(onRoomFinished);
  const onSocketErrorRef = useRef(onSocketError);

  useEffect(() => {
    onLanguageChangeRef.current = onLanguageChange;
  }, [onLanguageChange]);

  useEffect(() => {
    onRoomFinishedRef.current = onRoomFinished;
  }, [onRoomFinished]);

  useEffect(() => {
    onSocketErrorRef.current = onSocketError;
  }, [onSocketError]);

  useEffect(() => {
    if (!slug || !token || !user) {
      setSession(null);
      setSocketState(null);
      setParticipants([]);
      setProctorAlerts([]);
      setConnectionStatus('disconnected');
      setSynced(false);
      return;
    }

    const ydoc = new Y.Doc();
    const awareness = new Awareness(ydoc);
    const socket = createRoomSocket(token);

    socketRef.current = socket;
    joinedRef.current = false;
    setSession({ ydoc, awareness });
    setSocketState(socket);
    setParticipants([]);
    setMessages([]);
    setProctorAlerts([]);
    setSynced(false);
    setConnectionStatus('connecting');

    const handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
      if (origin === REMOTE_ORIGIN || !joinedRef.current) {
        return;
      }
      socket.emit('yjs-update', { slug, update });
    };

    const handleAwarenessUpdate = (
      changed: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ): void => {
      if (origin === REMOTE_ORIGIN || !joinedRef.current) {
        return;
      }
      const changedClients = [...changed.added, ...changed.updated, ...changed.removed];
      if (changedClients.length === 0) {
        return;
      }
      const update = encodeAwarenessUpdate(awareness, changedClients);
      socket.emit('yjs-awareness-update', { slug, update });
    };

    ydoc.on('update', handleDocUpdate);
    awareness.on('update', handleAwarenessUpdate);

    socket.on('connect', () => {
      setConnectionStatus('connected');
      socket.emit('join-room', { slug }, (ack) => {
        if (!ack.ok) {
          onSocketErrorRef.current?.(ack.error);
          return;
        }

        joinedRef.current = true;
        onLanguageChangeRef.current(ack.language);
        if (ack.status === 'FINISHED') {
          onRoomFinishedRef.current(ack.status);
        }

        awareness.setLocalStateField('user', {
          id: ack.self.id,
          name: ack.self.email,
          role: ack.self.role,
          color: ack.self.color,
        });

        const initialAwareness = encodeAwarenessUpdate(awareness, [ydoc.clientID]);
        socket.emit('yjs-awareness-update', { slug, update: initialAwareness });
      });
    });

    socket.on('disconnect', () => {
      joinedRef.current = false;
      setConnectionStatus('disconnected');
    });

    socket.on('connect_error', (error: Error) => {
      joinedRef.current = false;
      setConnectionStatus('disconnected');
      onSocketErrorRef.current?.({
        code: 'SOCKET_CONNECT_ERROR',
        message: error.message || 'No se pudo conectar al servidor en tiempo real',
      });
    });

    socket.on('user-list', (payload) => {
      if (payload.slug === slug) {
        setParticipants(payload.users);
      }
    });

    socket.on('yjs-sync', (payload) => {
      if (payload.slug !== slug) {
        return;
      }
      const update = toUint8Array(payload.update);
      if (update) {
        Y.applyUpdate(ydoc, update, REMOTE_ORIGIN);
      }
      setSynced(true);
    });

    socket.on('yjs-update', (payload) => {
      if (payload.slug !== slug) {
        return;
      }
      const update = toUint8Array(payload.update);
      if (update) {
        Y.applyUpdate(ydoc, update, REMOTE_ORIGIN);
      }
    });

    socket.on('yjs-awareness-update', (payload) => {
      if (payload.slug !== slug) {
        return;
      }
      const update = toUint8Array(payload.update);
      if (update) {
        applyAwarenessUpdate(awareness, update, REMOTE_ORIGIN);
      }
    });

    socket.on('language-change', (payload) => {
      if (payload.slug === slug) {
        onLanguageChangeRef.current(payload.language);
      }
    });

    socket.on('chat-message', (message) => {
      if (message.roomSlug === slug) {
        setMessages((prev) => [...prev, message]);
      }
    });

    socket.on('proctor-alert', (alert) => {
      if (alert.roomSlug === slug) {
        setProctorAlerts((prev) => [...prev, alert]);
      }
    });

    socket.on('room-finished', (payload) => {
      if (payload.slug === slug) {
        onRoomFinishedRef.current(payload.status);
      }
    });

    socket.on('socket-error', (error) => {
      onSocketErrorRef.current?.(error);
    });

    socket.connect();

    return () => {
      if (joinedRef.current && socket.connected) {
        socket.emit('leave-room', { slug });
      }
      joinedRef.current = false;

      ydoc.off('update', handleDocUpdate);
      awareness.off('update', handleAwarenessUpdate);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;

      awareness.destroy();
      ydoc.destroy();
      setSession(null);
      setSocketState(null);
    };
  }, [slug, token, user]);

  const sendChatMessage = useCallback(
    (content: string) => {
      const trimmed = content.trim();
      if (!slug || !trimmed || !socketRef.current || !joinedRef.current) {
        return;
      }
      socketRef.current.emit('chat-message', { slug, content: trimmed });
    },
    [slug],
  );

  const emitLanguageChange = useCallback(
    (language: SupportedLanguage) => {
      if (!slug || !socketRef.current || !joinedRef.current) {
        return;
      }
      socketRef.current.emit('language-change', { slug, language });
    },
    [slug],
  );

  const emitProctorAlert = useCallback(
    (reason: ProctorAlertReason) => {
      if (!slug || !user || !socketRef.current || !joinedRef.current) {
        return;
      }
      socketRef.current.emit('proctor-alert', {
        roomSlug: slug,
        userId: user.id,
        userEmail: user.email,
        reason,
        createdAt: new Date().toISOString(),
      });
    },
    [slug, user],
  );

  return {
    session,
    socket: socketState,
    participants,
    messages,
    proctorAlerts,
    connectionStatus,
    synced,
    sendChatMessage,
    emitLanguageChange,
    emitProctorAlert,
  };
}
