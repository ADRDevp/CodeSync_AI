import { z } from 'zod';
import { roomStatusSchema, roomSlugParamSchema, supportedLanguageSchema } from './schemas.js';
import type { InterviewType, RoomStatus, SupportedLanguage, UserRole } from './constants.js';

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

export const PROCTOR_ALERT_REASONS = ['EXTERNAL_PASTE_ATTEMPT', 'SCREEN_SHARE_STOPPED'] as const;
export type ProctorAlertReason = (typeof PROCTOR_ALERT_REASONS)[number];

export const webrtcSessionDescriptionSchema = z
  .object({
    type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
    sdp: z.string().optional(),
  })
  .passthrough();

export type WebRtcSessionDescription = z.infer<typeof webrtcSessionDescriptionSchema>;

export const webrtcIceCandidateSchema = z
  .object({
    candidate: z.string(),
    sdpMid: z.string().nullable().optional(),
    sdpMLineIndex: z.number().nullable().optional(),
    usernameFragment: z.string().nullable().optional(),
  })
  .passthrough();

export type WebRtcIceCandidate = z.infer<typeof webrtcIceCandidateSchema>;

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

export const webrtcOfferPayloadSchema = z
  .object({
    roomSlug: roomSlugParamSchema.shape.slug,
    targetUserId: z.uuid().optional(),
    sdp: webrtcSessionDescriptionSchema,
  })
  .passthrough();
export type WebRtcOfferPayload = z.infer<typeof webrtcOfferPayloadSchema>;

export const webrtcAnswerPayloadSchema = z
  .object({
    roomSlug: roomSlugParamSchema.shape.slug,
    targetUserId: z.uuid().optional(),
    sdp: webrtcSessionDescriptionSchema,
  })
  .passthrough();
export type WebRtcAnswerPayload = z.infer<typeof webrtcAnswerPayloadSchema>;

export const webrtcIceCandidatePayloadSchema = z
  .object({
    roomSlug: roomSlugParamSchema.shape.slug,
    targetUserId: z.uuid().optional(),
    candidate: webrtcIceCandidateSchema,
  })
  .passthrough();
export type WebRtcIceCandidatePayload = z.infer<typeof webrtcIceCandidatePayloadSchema>;

export const mediaStateChangePayloadSchema = z
  .object({
    roomSlug: roomSlugParamSchema.shape.slug,
    userId: z.uuid(),
    cameraEnabled: z.boolean(),
    micEnabled: z.boolean(),
    screenSharing: z.boolean(),
  })
  .strict();
export type MediaStateChangePayload = z.infer<typeof mediaStateChangePayloadSchema>;

export const proctorAlertPayloadSchema = z
  .object({
    roomSlug: roomSlugParamSchema.shape.slug,
    userId: z.uuid(),
    userEmail: z.email(),
    reason: z.enum(PROCTOR_ALERT_REASONS),
    createdAt: z.string().min(1),
  })
  .strict();
export type ProctorAlertPayload = z.infer<typeof proctorAlertPayloadSchema>;

export interface RelayedWebRtcOfferPayload extends WebRtcOfferPayload {
  fromUserId: string;
}

export interface RelayedWebRtcAnswerPayload extends WebRtcAnswerPayload {
  fromUserId: string;
}

export interface RelayedWebRtcIceCandidatePayload extends WebRtcIceCandidatePayload {
  fromUserId: string;
}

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
      interviewType: InterviewType;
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
  'webrtc-offer': (payload: WebRtcOfferPayload) => void;
  'webrtc-answer': (payload: WebRtcAnswerPayload) => void;
  'webrtc-ice-candidate': (payload: WebRtcIceCandidatePayload) => void;
  'media-state-change': (payload: MediaStateChangePayload) => void;
  'proctor-alert': (payload: ProctorAlertPayload) => void;
}

export interface ServerToClientEvents {
  'user-list': (payload: UserListPayload) => void;
  'language-change': (payload: LanguageChangedEvent) => void;
  'chat-message': (payload: ChatMessage) => void;
  'room-finished': (payload: RoomFinishedEvent) => void;
  'yjs-sync': (payload: YjsBinaryPayload) => void;
  'yjs-update': (payload: YjsBinaryPayload) => void;
  'yjs-awareness-update': (payload: YjsBinaryPayload) => void;
  'webrtc-offer': (payload: RelayedWebRtcOfferPayload) => void;
  'webrtc-answer': (payload: RelayedWebRtcAnswerPayload) => void;
  'webrtc-ice-candidate': (payload: RelayedWebRtcIceCandidatePayload) => void;
  'media-state-change': (payload: MediaStateChangePayload) => void;
  'proctor-alert': (payload: ProctorAlertPayload) => void;
  'socket-error': (payload: SocketErrorPayload) => void;
}
