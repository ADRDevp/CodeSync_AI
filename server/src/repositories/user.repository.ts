import type { UserDTO, UserRole } from '@codesync/shared';
import type { User } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { toUserDTO } from './mappers.js';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  role: UserRole;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { email },
  });
}

export async function findUserById(id: string): Promise<UserDTO | null> {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  return user ? toUserDTO(user) : null;
}

export async function createUser(input: CreateUserInput): Promise<UserDTO> {
  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash: input.passwordHash,
      role: input.role,
    },
    select: {
      id: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  return toUserDTO(user);
}
