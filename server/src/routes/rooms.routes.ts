import {
  createRoomRequestSchema,
  roomSlugParamSchema,
  type CreateRoomResponse,
  type EvaluateRoomResponse,
  type FinishRoomResponse,
  type GetRoomResponse,
  type ListRoomsResponse,
} from '@codesync/shared';
import { Prisma } from '@prisma/client';
import { Router, type Request, type Response } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { evaluateRateLimiter } from '../middleware/rate-limit.middleware.js';
import { emitRoomFinished } from '../realtime/socket.js';
import { yjsRoomManager } from '../realtime/yjs-room-manager.js';
import { createAiEvaluation } from '../repositories/evaluation.repository.js';
import {
  createRoom,
  findRoomBySlug,
  findRoomBySlugWithLatestSnapshot,
  findRoomsByUserId,
  markRoomAsFinished,
} from '../repositories/room.repository.js';
import { evaluateCodeWithAI } from '../services/ai-evaluator.service.js';
import { getInitialRoomCode } from '../services/snapshot.service.js';
import { AppError } from '../utils/errors.js';
import { generateRoomSlug } from '../utils/slug.js';

export const roomsRouter = Router();

const MAX_SLUG_RETRIES = 5;

roomsRouter.use(requireAuth);

roomsRouter.get('/', async (req: Request, res: Response<ListRoomsResponse>) => {
  if (!req.user) {
    throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
  }

  const rooms = await findRoomsByUserId(req.user.id);
  res.status(200).json({ rooms });
});

roomsRouter.post('/', async (req: Request, res: Response<CreateRoomResponse>) => {
  if (!req.user) {
    throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
  }

  const input = createRoomRequestSchema.parse(req.body ?? {});

  for (let attempt = 0; attempt < MAX_SLUG_RETRIES; attempt += 1) {
    try {
      const room = await createRoom({
        slug: generateRoomSlug(),
        language: input.language,
        interviewType: input.interviewType,
        createdById: req.user.id,
      });

      res.status(201).json({ room });
      return;
    } catch (error: unknown) {
      const isSlugCollision =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

      if (!isSlugCollision || attempt === MAX_SLUG_RETRIES - 1) {
        throw error;
      }
    }
  }
});

roomsRouter.get('/:slug', async (req: Request, res: Response<GetRoomResponse>) => {
  const { slug } = roomSlugParamSchema.parse(req.params);
  const room = await findRoomBySlugWithLatestSnapshot(slug);

  if (!room) {
    throw new AppError(404, 'Room not found', 'ROOM_NOT_FOUND');
  }

  res.status(200).json({ room });
});

roomsRouter.patch(
  '/:slug/finish',
  requireRole('INTERVIEWER'),
  async (req: Request, res: Response<FinishRoomResponse>) => {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const { slug } = roomSlugParamSchema.parse(req.params);
    const existing = await findRoomBySlug(slug);

    if (!existing) {
      throw new AppError(404, 'Room not found', 'ROOM_NOT_FOUND');
    }

    if (existing.createdById !== req.user.id) {
      throw new AppError(403, 'Only the room creator can finish this interview', 'FORBIDDEN');
    }

    if (existing.status === 'FINISHED') {
      res.status(200).json({ room: existing });
      return;
    }

    const room = await markRoomAsFinished(slug);
    await yjsRoomManager.markFinishedAndFlush(slug);
    emitRoomFinished(slug);
    res.status(200).json({ room });
  },
);

roomsRouter.post(
  '/:slug/evaluate',
  evaluateRateLimiter,
  requireRole('INTERVIEWER'),
  async (req: Request, res: Response<EvaluateRoomResponse>) => {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const { slug } = roomSlugParamSchema.parse(req.params);
    const room = await findRoomBySlug(slug);

    if (!room) {
      throw new AppError(404, 'Room not found', 'ROOM_NOT_FOUND');
    }

    if (room.createdById !== req.user.id) {
      throw new AppError(403, 'Only the room creator can evaluate this interview', 'FORBIDDEN');
    }

    // Force an immediate CRDT flush before reading code so pending edits (<10s debounce) are included.
    const flushedCode = await yjsRoomManager.flushRoomSnapshot(slug);
    const code = flushedCode ?? (await getInitialRoomCode(room.id)) ?? '';

    const result = await evaluateCodeWithAI({
      code,
      language: room.language,
    });

    const evaluation = await createAiEvaluation({
      roomId: room.id,
      result,
    });

    res.status(201).json({ evaluation });
  },
);
