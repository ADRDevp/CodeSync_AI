import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import {
  chatMessagePayloadSchema,
  joinRoomPayloadSchema,
  languageChangePayloadSchema,
  mediaStateChangePayloadSchema,
  proctorAlertPayloadSchema,
  roomSlugOnlyPayloadSchema,
  webrtcAnswerPayloadSchema,
  webrtcIceCandidatePayloadSchema,
  webrtcOfferPayloadSchema,
  type ChatMessage,
  type ClientToServerEvents,
  type PresenceUser,
  type ServerToClientEvents,
} from '@codesync/shared';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { Server, type DefaultEventsMap } from 'socket.io';
import { allowedOrigins } from '../config/env.js';
import { updateRoomLanguage } from '../repositories/room.repository.js';
import { verifyAccessToken, type JwtUserClaims } from '../utils/jwt.js';
import { assignUserColor } from './colors.js';
import { yjsRoomManager } from './yjs-room-manager.js';

interface SocketData {
  user: JwtUserClaims;
  presence: PresenceUser;
}

type TypedSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

let ioInstance: TypedSocketServer | null = null;

function extractTokenFromAuth(auth: unknown): string | null {
  if (typeof auth !== 'object' || auth === null || !('token' in auth)) {
    return null;
  }

  const rawToken = auth.token;
  if (typeof rawToken !== 'string') {
    return null;
  }

  const trimmed = rawToken.startsWith('Bearer ')
    ? rawToken.slice('Bearer '.length).trim()
    : rawToken.trim();

  return trimmed.length > 0 ? trimmed : null;
}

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

function parseBinaryEventPayload(payload: unknown): { slug: string; update: Uint8Array } | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  if (!('slug' in payload) || !('update' in payload)) {
    return null;
  }

  const parsedSlug = roomSlugOnlyPayloadSchema.safeParse({ slug: payload.slug });
  if (!parsedSlug.success) {
    return null;
  }

  const update = toUint8Array(payload.update);
  if (!update) {
    return null;
  }

  return {
    slug: parsedSlug.data.slug,
    update,
  };
}

export function initSocketServer(
  httpServer: HttpServer,
  pubClient: Redis,
  subClient: Redis,
): TypedSocketServer {
  const io: TypedSocketServer = new Server(httpServer, {
    cors: {
      origin: [...allowedOrigins],
      credentials: true,
    },
    adapter: createAdapter(pubClient, subClient),
  });

  io.use((socket, next) => {
    const token = extractTokenFromAuth(socket.handshake.auth);
    if (!token) {
      next(new Error('Authentication token is required'));
      return;
    }

    try {
      const claims = verifyAccessToken(token);
      socket.data.user = claims;
      socket.data.presence = {
        id: claims.id,
        email: claims.email,
        role: claims.role,
        color: assignUserColor(claims.id),
      };
      next();
    } catch {
      next(new Error('Invalid or expired authentication token'));
    }
  });

  io.on('connection', (socket) => {
    const presence = socket.data.presence;

    socket.on('join-room', (rawPayload, ack) => {
      const parsed = joinRoomPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack({
          ok: false,
          error: {
            code: 'INVALID_ROOM_SLUG',
            message: parsed.error.issues[0]?.message ?? 'Invalid room slug',
          },
        });
        return;
      }

      const { slug } = parsed.data;

      void yjsRoomManager
        .joinRoom(slug, socket.id, presence)
        .then(async (joined) => {
          if (!joined) {
            ack({
              ok: false,
              error: {
                code: 'ROOM_NOT_FOUND',
                message: 'Room not found',
              },
            });
            return;
          }

          await socket.join(slug);

          ack({
            ok: true,
            roomSlug: slug,
            language: joined.language,
            interviewType: joined.interviewType,
            status: joined.status,
            self: presence,
          });

          socket.emit('yjs-sync', {
            slug,
            update: joined.yjsState,
          });

          if (joined.awarenessState) {
            socket.emit('yjs-awareness-update', {
              slug,
              update: joined.awarenessState,
            });
          }

          io.to(slug).emit('user-list', {
            slug,
            users: joined.users,
          });
        })
        .catch((error: unknown) => {
          console.error(`[Socket:join-room:${slug}] error:`, error);
          ack({
            ok: false,
            error: {
              code: 'JOIN_ROOM_FAILED',
              message: 'Failed to join room session',
            },
          });
        });
    });

    socket.on('leave-room', (rawPayload) => {
      const parsed = roomSlugOnlyPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }

      const { slug } = parsed.data;
      void yjsRoomManager
        .leaveRoom(slug, socket.id)
        .then(async (result) => {
          await socket.leave(slug);
          if (!result) {
            return;
          }

          if (result.awarenessRemovalUpdate) {
            socket.to(slug).emit('yjs-awareness-update', {
              slug,
              update: result.awarenessRemovalUpdate,
            });
          }

          io.to(slug).emit('user-list', {
            slug,
            users: result.users,
          });
        })
        .catch((error: unknown) => {
          console.error(`[Socket:leave-room:${slug}] error:`, error);
        });
    });

    socket.on('yjs-update', (rawPayload) => {
      const parsed = parseBinaryEventPayload(rawPayload);
      if (!parsed) {
        socket.emit('socket-error', {
          code: 'INVALID_YJS_PAYLOAD',
          message: 'Invalid Yjs update payload',
        });
        return;
      }

      void yjsRoomManager
        .applyClientUpdate(parsed.slug, parsed.update, socket.id)
        .then((result) => {
          if (!result.accepted) {
            socket.emit('socket-error', {
              code: 'YJS_UPDATE_REJECTED',
              message: result.reason ?? 'Yjs update rejected',
            });
            return;
          }

          socket.to(parsed.slug).emit('yjs-update', {
            slug: parsed.slug,
            update: parsed.update,
          });
        })
        .catch((error: unknown) => {
          console.error(`[Socket:yjs-update:${parsed.slug}] error:`, error);
        });
    });

    socket.on('yjs-awareness-update', (rawPayload) => {
      const parsed = parseBinaryEventPayload(rawPayload);
      if (!parsed) {
        return;
      }

      const applied = yjsRoomManager.applyAwarenessUpdate(parsed.slug, parsed.update, socket.id);
      if (applied) {
        socket.to(parsed.slug).emit('yjs-awareness-update', {
          slug: parsed.slug,
          update: parsed.update,
        });
      }
    });

    socket.on('language-change', (rawPayload) => {
      const parsed = languageChangePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit('socket-error', {
          code: 'INVALID_LANGUAGE',
          message: parsed.error.issues[0]?.message ?? 'Invalid language payload',
        });
        return;
      }

      const { slug, language } = parsed.data;
      if (!yjsRoomManager.isParticipant(slug, socket.id)) {
        socket.emit('socket-error', {
          code: 'NOT_IN_ROOM',
          message: 'Join the room before changing language',
        });
        return;
      }

      if (!yjsRoomManager.updateLanguage(slug, language)) {
        socket.emit('socket-error', {
          code: 'ROOM_READ_ONLY',
          message: 'Cannot change language on a finished room',
        });
        return;
      }

      void updateRoomLanguage(slug, language)
        .then(() => {
          io.to(slug).emit('language-change', {
            slug,
            language,
            updatedById: presence.id,
          });
        })
        .catch((error: unknown) => {
          console.error(`[Socket:language-change:${slug}] error:`, error);
          socket.emit('socket-error', {
            code: 'LANGUAGE_UPDATE_FAILED',
            message: 'Failed to persist language change',
          });
        });
    });

    socket.on('chat-message', (rawPayload) => {
      const parsed = chatMessagePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit('socket-error', {
          code: 'INVALID_CHAT_MESSAGE',
          message: parsed.error.issues[0]?.message ?? 'Invalid chat message',
        });
        return;
      }

      const { slug, content } = parsed.data;
      if (!yjsRoomManager.isParticipant(slug, socket.id)) {
        socket.emit('socket-error', {
          code: 'NOT_IN_ROOM',
          message: 'Join the room before sending messages',
        });
        return;
      }

      const message: ChatMessage = {
        id: crypto.randomUUID(),
        roomSlug: slug,
        sender: presence,
        content,
        createdAt: new Date().toISOString(),
      };

      io.to(slug).emit('chat-message', message);
    });

    socket.on('webrtc-offer', (rawPayload) => {
      const parsed = webrtcOfferPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        console.warn('[Socket:webrtc-offer] Invalid payload:', parsed.error.issues);
        socket.emit('socket-error', {
          code: 'INVALID_WEBRTC_OFFER',
          message: 'Invalid WebRTC offer payload',
        });
        return;
      }

      const { roomSlug, targetUserId, sdp } = parsed.data;
      if (!yjsRoomManager.isParticipant(roomSlug, socket.id)) {
        return;
      }

      const relayedPayload = {
        roomSlug,
        ...(targetUserId !== undefined ? { targetUserId } : {}),
        sdp,
        fromUserId: presence.id,
      };

      if (targetUserId !== undefined) {
        const targetSockets = yjsRoomManager.getSocketIdsForUserInRoom(roomSlug, targetUserId);
        for (const targetSocketId of targetSockets) {
          if (targetSocketId !== socket.id) {
            io.to(targetSocketId).emit('webrtc-offer', relayedPayload);
          }
        }
      } else {
        socket.to(roomSlug).emit('webrtc-offer', relayedPayload);
      }
    });

    socket.on('webrtc-answer', (rawPayload) => {
      const parsed = webrtcAnswerPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        console.warn('[Socket:webrtc-answer] Invalid payload:', parsed.error.issues);
        socket.emit('socket-error', {
          code: 'INVALID_WEBRTC_ANSWER',
          message: 'Invalid WebRTC answer payload',
        });
        return;
      }

      const { roomSlug, targetUserId, sdp } = parsed.data;
      if (!yjsRoomManager.isParticipant(roomSlug, socket.id)) {
        return;
      }

      const relayedPayload = {
        roomSlug,
        ...(targetUserId !== undefined ? { targetUserId } : {}),
        sdp,
        fromUserId: presence.id,
      };

      if (targetUserId !== undefined) {
        const targetSockets = yjsRoomManager.getSocketIdsForUserInRoom(roomSlug, targetUserId);
        for (const targetSocketId of targetSockets) {
          if (targetSocketId !== socket.id) {
            io.to(targetSocketId).emit('webrtc-answer', relayedPayload);
          }
        }
      } else {
        socket.to(roomSlug).emit('webrtc-answer', relayedPayload);
      }
    });

    socket.on('webrtc-ice-candidate', (rawPayload) => {
      const parsed = webrtcIceCandidatePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        console.warn('[Socket:webrtc-ice-candidate] Invalid payload:', parsed.error.issues);
        return;
      }

      const { roomSlug, targetUserId, candidate } = parsed.data;
      if (!yjsRoomManager.isParticipant(roomSlug, socket.id)) {
        return;
      }

      const relayedPayload = {
        roomSlug,
        ...(targetUserId !== undefined ? { targetUserId } : {}),
        candidate,
        fromUserId: presence.id,
      };

      if (targetUserId !== undefined) {
        const targetSockets = yjsRoomManager.getSocketIdsForUserInRoom(roomSlug, targetUserId);
        for (const targetSocketId of targetSockets) {
          if (targetSocketId !== socket.id) {
            io.to(targetSocketId).emit('webrtc-ice-candidate', relayedPayload);
          }
        }
      } else {
        socket.to(roomSlug).emit('webrtc-ice-candidate', relayedPayload);
      }
    });

    socket.on('media-state-change', (rawPayload) => {
      const parsed = mediaStateChangePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        console.warn('[Socket:media-state-change] Invalid payload:', parsed.error.issues);
        return;
      }

      const { roomSlug, cameraEnabled, micEnabled, screenSharing } = parsed.data;
      if (!yjsRoomManager.isParticipant(roomSlug, socket.id)) {
        return;
      }

      socket.to(roomSlug).emit('media-state-change', {
        roomSlug,
        userId: presence.id,
        cameraEnabled,
        micEnabled,
        screenSharing,
      });
    });

    socket.on('proctor-alert', (rawPayload) => {
      const parsed = proctorAlertPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        console.warn('[Socket:proctor-alert] Invalid payload:', parsed.error.issues);
        return;
      }

      const { roomSlug, reason } = parsed.data;
      if (!yjsRoomManager.isParticipant(roomSlug, socket.id)) {
        return;
      }

      io.to(roomSlug).emit('proctor-alert', {
        roomSlug,
        userId: presence.id,
        userEmail: presence.email,
        reason,
        createdAt: new Date().toISOString(),
      });
    });

    socket.on('disconnect', () => {
      void yjsRoomManager
        .removeSocketFromAllRooms(socket.id)
        .then((leftRooms) => {
          for (const entry of leftRooms) {
            if (entry.awarenessRemovalUpdate) {
              socket.to(entry.slug).emit('yjs-awareness-update', {
                slug: entry.slug,
                update: entry.awarenessRemovalUpdate,
              });
            }
            io.to(entry.slug).emit('user-list', {
              slug: entry.slug,
              users: entry.users,
            });
          }
        })
        .catch((error: unknown) => {
          console.error('[Socket:disconnect] cleanup error:', error);
        });
    });
  });

  ioInstance = io;
  return io;
}

export function emitRoomFinished(slug: string): void {
  if (!ioInstance) {
    return;
  }

  ioInstance.to(slug).emit('room-finished', {
    slug,
    status: 'FINISHED',
    finishedAt: new Date().toISOString(),
  });
}

export async function closeSocketServer(): Promise<void> {
  if (!ioInstance) {
    return;
  }

  const serverToClose = ioInstance;
  ioInstance = null;

  await new Promise<void>((resolve) => {
    void serverToClose.close(() => {
      resolve();
    });
  });
}
