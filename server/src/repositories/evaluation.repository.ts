import type { AiEvaluationDTO, CodeEvaluationResult } from '@codesync/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { toAiEvaluationDTO } from './mappers.js';

export interface CreateAiEvaluationInput {
  roomId: string;
  result: CodeEvaluationResult;
}

export async function createAiEvaluation(input: CreateAiEvaluationInput): Promise<AiEvaluationDTO> {
  const feedbackJson: Prisma.InputJsonObject = {
    summary: input.result.summary,
    strengths: input.result.strengths,
    bugs: input.result.bugs,
  };

  const created = await prisma.aiEvaluation.create({
    data: {
      roomId: input.roomId,
      timeComplexity: input.result.timeComplexity,
      spaceComplexity: input.result.spaceComplexity,
      score: input.result.score,
      feedbackJson,
    },
  });

  return toAiEvaluationDTO(created);
}

export async function findLatestEvaluationByRoomId(
  roomId: string,
): Promise<AiEvaluationDTO | null> {
  const evaluation = await prisma.aiEvaluation.findFirst({
    where: { roomId },
    orderBy: { createdAt: 'desc' },
  });

  return evaluation ? toAiEvaluationDTO(evaluation) : null;
}

export async function findEvaluationsByRoomId(roomId: string): Promise<AiEvaluationDTO[]> {
  const evaluations = await prisma.aiEvaluation.findMany({
    where: { roomId },
    orderBy: { createdAt: 'desc' },
  });

  return evaluations.map(toAiEvaluationDTO);
}
