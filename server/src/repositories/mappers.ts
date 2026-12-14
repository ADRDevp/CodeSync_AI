import {
  aiFeedbackSchema,
  type AiEvaluationDTO,
  type AiFeedback,
  type RoomCreatorDTO,
  type RoomDetailDTO,
  type RoomDTO,
  type SessionSnapshotDTO,
  type UserDTO,
} from '@codesync/shared';
import type { AiEvaluation, Prisma, Room, SessionSnapshot } from '@prisma/client';

type UserPublicRow = Prisma.UserGetPayload<{
  select: {
    id: true;
    email: true;
    role: true;
    createdAt: true;
  };
}>;

type RoomWithDetailsRow = Prisma.RoomGetPayload<{
  include: {
    createdBy: {
      select: {
        id: true;
        email: true;
        role: true;
      };
    };
    snapshots: {
      orderBy: {
        createdAt: 'desc';
      };
      take: 1;
    };
    evaluations: {
      orderBy: {
        createdAt: 'desc';
      };
      take: 1;
    };
  };
}>;

export function toUserDTO(user: UserPublicRow): UserDTO {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toRoomDTO(room: Room): RoomDTO {
  return {
    id: room.id,
    slug: room.slug,
    language: room.language,
    interviewType: room.interviewType,
    status: room.status,
    createdById: room.createdById,
    createdAt: room.createdAt.toISOString(),
  };
}

export function toSessionSnapshotDTO(snapshot: SessionSnapshot): SessionSnapshotDTO {
  return {
    id: snapshot.id,
    roomId: snapshot.roomId,
    codeContent: snapshot.codeContent,
    createdAt: snapshot.createdAt.toISOString(),
  };
}

function parseFeedbackJson(raw: Prisma.JsonValue): AiFeedback {
  const parsed = aiFeedbackSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }

  return {
    summary: 'Resumen no disponible.',
    strengths: [],
    bugs: [],
  };
}

export function toAiEvaluationDTO(evaluation: AiEvaluation): AiEvaluationDTO {
  return {
    id: evaluation.id,
    roomId: evaluation.roomId,
    timeComplexity: evaluation.timeComplexity,
    spaceComplexity: evaluation.spaceComplexity,
    score: evaluation.score,
    feedbackJson: parseFeedbackJson(evaluation.feedbackJson),
    createdAt: evaluation.createdAt.toISOString(),
  };
}

export function toRoomDetailDTO(room: RoomWithDetailsRow): RoomDetailDTO {
  const latestSnapshot = room.snapshots[0];
  const latestEvaluation = room.evaluations[0];
  const createdBy: RoomCreatorDTO = {
    id: room.createdBy.id,
    email: room.createdBy.email,
    role: room.createdBy.role,
  };

  return {
    ...toRoomDTO(room),
    createdBy,
    latestSnapshot: latestSnapshot ? toSessionSnapshotDTO(latestSnapshot) : null,
    latestEvaluation: latestEvaluation ? toAiEvaluationDTO(latestEvaluation) : null,
  };
}
