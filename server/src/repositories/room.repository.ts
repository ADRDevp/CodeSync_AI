import type { InterviewType, RoomDetailDTO, RoomDTO, SupportedLanguage } from '@codesync/shared';
import { prisma } from '../lib/prisma.js';
import { toRoomDetailDTO, toRoomDTO } from './mappers.js';

export interface CreateRoomInput {
  slug: string;
  language: SupportedLanguage;
  interviewType: InterviewType;
  createdById: string;
}

export async function createRoom(input: CreateRoomInput): Promise<RoomDTO> {
  const room = await prisma.room.create({
    data: {
      slug: input.slug,
      language: input.language,
      interviewType: input.interviewType,
      createdById: input.createdById,
    },
  });

  return toRoomDTO(room);
}

export async function findRoomBySlug(slug: string): Promise<RoomDTO | null> {
  const room = await prisma.room.findUnique({
    where: { slug },
  });

  return room ? toRoomDTO(room) : null;
}

export async function findRoomBySlugWithLatestSnapshot(
  slug: string,
): Promise<RoomDetailDTO | null> {
  const room = await prisma.room.findUnique({
    where: { slug },
    include: {
      createdBy: {
        select: {
          id: true,
          email: true,
          role: true,
        },
      },
      snapshots: {
        orderBy: {
          createdAt: 'desc',
        },
        take: 1,
      },
      evaluations: {
        orderBy: {
          createdAt: 'desc',
        },
        take: 1,
      },
    },
  });

  return room ? toRoomDetailDTO(room) : null;
}

export async function findRoomsByUserId(userId: string): Promise<RoomDTO[]> {
  const rooms = await prisma.room.findMany({
    where: { createdById: userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  return rooms.map(toRoomDTO);
}

export async function markRoomAsFinished(slug: string): Promise<RoomDTO> {
  const room = await prisma.room.update({
    where: { slug },
    data: { status: 'FINISHED' },
  });

  return toRoomDTO(room);
}

export async function updateRoomLanguage(
  slug: string,
  language: SupportedLanguage,
): Promise<RoomDTO> {
  const room = await prisma.room.update({
    where: { slug },
    data: { language },
  });

  return toRoomDTO(room);
}
