import type { ClientToServerEvents, ServerToClientEvents } from '@codesync/shared';
import { io, type Socket } from 'socket.io-client';

export type RoomSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SOCKET_BASE_URL = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '') || '/';

export function createRoomSocket(token: string): RoomSocket {
  return io(SOCKET_BASE_URL, {
    auth: { token },
    autoConnect: false,
    transports: ['websocket', 'polling'],
  });
}
