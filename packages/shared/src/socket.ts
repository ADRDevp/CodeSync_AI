import { z } from 'zod';
import { roomStatusSchema, roomSlugParamSchema, supportedLanguageSchema } from './schemas.js';
import type { RoomStatus, SupportedLanguage, UserRole } from './constants.js';

export interface PresenceUser {
  id: string;
  email: string;
  role: UserRole;
  color: string;
}

export interface ChatMessage {
  id: string;
  roomSlug: string;
  sender: PresenceUser;
  content: string;
  createdAt: string;
}

export const joinRoomPayloadSchema = roomSlugParamSchema;
export type JoinRoomPayload = z.infer<typeof joinRoomPayloadSchema>;

export const roomSlugOnlyPayloadSchema = roomSlugParamSchema;
export type RoomSlugOnlyPayload = z.infer<typeof roomSlugOnlyPayloadSchema>;

export const languageChangePayloadSchema = z
  .object({
    slug: roomSlugParamSchema.shape.slug,
    language: supportedLanguageSchema,
  })
  .strict();
export type LanguageChangePayload = z.infer<typeof languageChangePayloadSchema>;

export const chatMessagePayloadSchema = z
  .object({
    slug: roomSlugParamSchema.shape.slug,
    content: z
      .string()
      .trim()
      .min(1, 'El mensaje no puede estar vacío')
      .max(2000, 'El mensaje no puede superar los 2000 caracteres'),
  })
  .strict();
export type ChatMessagePayload = z.infer<typeof chatMessagePayloadSchema>;

export const yjsBinaryPayloadSchema = z.object({
  slug: roomSlugParamSchema.shape.slug,
  update: z.instanceof(Uint8Array),
});

export interface YjsBinaryPayload {
  slug: string;
  update: Uint8Array;
}

export interface UserListPayload {
  slug: string;
  users: PresenceUser[];
}

export interface LanguageChangedEvent {
  slug: string;
  language: SupportedLanguage;
  updatedById: string;
}

export interface RoomFinishedEvent {
  slug: string;
  status: RoomStatus;
  finishedAt: string;
}

export interface SocketErrorPayload {
  code: string;
  message: string;
}

export type JoinRoomAck =
  | {
      ok: true;
      roomSlug: string;
      language: SupportedLanguage;
      status: RoomStatus;
      self: PresenceUser;
    }
  | {
      ok: false;
      error: SocketErrorPayload;
    };

export const roomStatusEventSchema = z.object({
  slug: roomSlugParamSchema.shape.slug,
  status: roomStatusSchema,
});

export interface ClientToServerEvents {
  'join-room': (payload: JoinRoomPayload, ack: (response: JoinRoomAck) => void) => void;
  'leave-room': (payload: RoomSlugOnlyPayload) => void;
  'language-change': (payload: LanguageChangePayload) => void;
  'chat-message': (payload: ChatMessagePayload) => void;
  'yjs-update': (payload: YjsBinaryPayload) => void;
  'yjs-awareness-update': (payload: YjsBinaryPayload) => void;
}

export interface ServerToClientEvents {
  'user-list': (payload: UserListPayload) => void;
  'language-change': (payload: LanguageChangedEvent) => void;
  'chat-message': (payload: ChatMessage) => void;
  'room-finished': (payload: RoomFinishedEvent) => void;
  'yjs-sync': (payload: YjsBinaryPayload) => void;
  'yjs-update': (payload: YjsBinaryPayload) => void;
  'yjs-awareness-update': (payload: YjsBinaryPayload) => void;
  'socket-error': (payload: SocketErrorPayload) => void;
}
