import type { SessionSnapshotDTO } from '@codesync/shared';
import { prisma } from '../lib/prisma.js';
import { toSessionSnapshotDTO } from './mappers.js';

export interface CreateSessionSnapshotInput {
  roomId: string;
  codeContent: string;
}

export async function createSessionSnapshot(
  input: CreateSessionSnapshotInput,
): Promise<SessionSnapshotDTO> {
  const snapshot = await prisma.sessionSnapshot.create({
    data: {
      roomId: input.roomId,
      codeContent: input.codeContent,
    },
  });

  return toSessionSnapshotDTO(snapshot);
}

export async function findLatestSnapshotByRoomId(
  roomId: string,
): Promise<SessionSnapshotDTO | null> {
  const snapshot = await prisma.sessionSnapshot.findFirst({
    where: { roomId },
    orderBy: { createdAt: 'desc' },
  });

  return snapshot ? toSessionSnapshotDTO(snapshot) : null;
}
