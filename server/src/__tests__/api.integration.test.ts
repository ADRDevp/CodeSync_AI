import crypto from 'node:crypto';
import type { InterviewType, Role, RoomStatus } from '@prisma/client';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  role: Role;
  createdAt: Date;
}

interface StoredRoom {
  id: string;
  slug: string;
  language: string;
  interviewType: InterviewType;
  status: RoomStatus;
  createdById: string;
  createdAt: Date;
}

interface StoredSnapshot {
  id: string;
  roomId: string;
  codeContent: string;
  createdAt: Date;
}

interface StoredEvaluation {
  id: string;
  roomId: string;
  timeComplexity: string;
  spaceComplexity: string;
  score: number;
  feedbackJson: {
    summary: string;
    strengths: string[];
    bugs: string[];
  };
  createdAt: Date;
}

const mockStore = vi.hoisted(() => {
  process.env['NODE_ENV'] = 'test';
  process.env['PORT'] = '4000';
  process.env['DATABASE_URL'] =
    'postgresql://codesync:codesync@localhost:5432/codesync?schema=public';
  process.env['REDIS_URL'] = 'redis://localhost:6379';
  process.env['CLIENT_ORIGIN'] = 'http://localhost:5173';
  process.env['JWT_SECRET'] = 'codesync-integration-test-secret';
  process.env['JWT_EXPIRES_IN'] = '1h';
  process.env['GEMINI_API_KEY'] = 'test-gemini-key';
  process.env['GEMINI_MODEL'] = 'gemini-2.5-flash';

  return {
    users: [] as StoredUser[],
    rooms: [] as StoredRoom[],
    snapshots: [] as StoredSnapshot[],
    evaluations: [] as StoredEvaluation[],
    generateContentMock: vi.fn(),
  };
});

vi.mock('@google/genai', () => {
  const Type = {
    OBJECT: 'OBJECT',
    STRING: 'STRING',
    INTEGER: 'INTEGER',
    ARRAY: 'ARRAY',
  } as const;

  class MockGoogleGenAI {
    readonly models = {
      generateContent: mockStore.generateContentMock,
    };
  }

  return {
    GoogleGenAI: MockGoogleGenAI,
    Type,
  };
});

vi.mock('../lib/prisma.js', () => {
  const prismaMock = {
    user: {
      findUnique: ({
        where,
        select,
      }: {
        where: { email?: string; id?: string };
        select?: { id?: boolean; email?: boolean; role?: boolean; createdAt?: boolean };
      }): Promise<Partial<StoredUser> | null> => {
        const found = mockStore.users.find((u) =>
          where.email ? u.email === where.email : u.id === where.id,
        );
        if (!found) {
          return Promise.resolve(null);
        }
        if (select) {
          return Promise.resolve({
            id: found.id,
            email: found.email,
            role: found.role,
            createdAt: found.createdAt,
          });
        }
        return Promise.resolve(found);
      },
      create: ({
        data,
      }: {
        data: { email: string; passwordHash: string; role: Role };
      }): Promise<Omit<StoredUser, 'passwordHash'>> => {
        const created: StoredUser = {
          id: crypto.randomUUID(),
          email: data.email,
          passwordHash: data.passwordHash,
          role: data.role,
          createdAt: new Date(),
        };
        mockStore.users.push(created);
        return Promise.resolve({
          id: created.id,
          email: created.email,
          role: created.role,
          createdAt: created.createdAt,
        });
      },
    },
    room: {
      create: ({
        data,
      }: {
        data: {
          slug: string;
          language: string;
          interviewType: InterviewType;
          createdById: string;
        };
      }): Promise<StoredRoom> => {
        const created: StoredRoom = {
          id: crypto.randomUUID(),
          slug: data.slug,
          language: data.language,
          interviewType: data.interviewType,
          status: 'ACTIVE',
          createdById: data.createdById,
          createdAt: new Date(),
        };
        mockStore.rooms.push(created);
        return Promise.resolve(created);
      },
      findUnique: ({
        where,
        include,
      }: {
        where: { slug: string };
        include?: unknown;
      }): Promise<
        | (StoredRoom & {
            createdBy?: { id: string; email: string; role: Role };
            snapshots?: StoredSnapshot[];
            evaluations?: StoredEvaluation[];
          })
        | null
      > => {
        const room = mockStore.rooms.find((r) => r.slug === where.slug);
        if (!room) {
          return Promise.resolve(null);
        }

        if (!include) {
          return Promise.resolve(room);
        }

        const creator = mockStore.users.find((u) => u.id === room.createdById);
        const snapshots = mockStore.snapshots
          .filter((s) => s.roomId === room.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 1);
        const evaluations = mockStore.evaluations
          .filter((e) => e.roomId === room.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 1);

        return Promise.resolve({
          ...room,
          createdBy: creator
            ? { id: creator.id, email: creator.email, role: creator.role }
            : { id: room.createdById, email: 'unknown@codesync.ai', role: 'INTERVIEWER' },
          snapshots,
          evaluations,
        });
      },
      findMany: ({ where }: { where: { createdById: string } }): Promise<StoredRoom[]> => {
        return Promise.resolve(
          mockStore.rooms
            .filter((r) => r.createdById === where.createdById)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        );
      },
      update: ({
        where,
        data,
      }: {
        where: { slug: string };
        data: { status?: RoomStatus; language?: string };
      }): Promise<StoredRoom> => {
        const room = mockStore.rooms.find((r) => r.slug === where.slug);
        if (!room) {
          throw new Error('Room not found');
        }
        if (data.status !== undefined) {
          room.status = data.status;
        }
        if (data.language !== undefined) {
          room.language = data.language;
        }
        return Promise.resolve(room);
      },
    },
    sessionSnapshot: {
      create: ({
        data,
      }: {
        data: { roomId: string; codeContent: string };
      }): Promise<StoredSnapshot> => {
        const created: StoredSnapshot = {
          id: crypto.randomUUID(),
          roomId: data.roomId,
          codeContent: data.codeContent,
          createdAt: new Date(),
        };
        mockStore.snapshots.push(created);
        return Promise.resolve(created);
      },
      findFirst: ({ where }: { where: { roomId: string } }): Promise<StoredSnapshot | null> => {
        const latest = mockStore.snapshots
          .filter((s) => s.roomId === where.roomId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return Promise.resolve(latest ?? null);
      },
    },
    aiEvaluation: {
      create: ({
        data,
      }: {
        data: {
          roomId: string;
          timeComplexity: string;
          spaceComplexity: string;
          score: number;
          feedbackJson: StoredEvaluation['feedbackJson'];
        };
      }): Promise<StoredEvaluation> => {
        const created: StoredEvaluation = {
          id: crypto.randomUUID(),
          roomId: data.roomId,
          timeComplexity: data.timeComplexity,
          spaceComplexity: data.spaceComplexity,
          score: data.score,
          feedbackJson: data.feedbackJson,
          createdAt: new Date(),
        };
        mockStore.evaluations.push(created);
        return Promise.resolve(created);
      },
      findFirst: ({ where }: { where: { roomId: string } }): Promise<StoredEvaluation | null> => {
        const latest = mockStore.evaluations
          .filter((e) => e.roomId === where.roomId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return Promise.resolve(latest ?? null);
      },
      findMany: ({ where }: { where: { roomId: string } }): Promise<StoredEvaluation[]> => {
        return Promise.resolve(
          mockStore.evaluations
            .filter((e) => e.roomId === where.roomId)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
        );
      },
    },
    $disconnect: (): Promise<void> => Promise.resolve(),
  };

  return { prisma: prismaMock };
});

import { createApp } from '../app.js';

interface AuthBody {
  token: string;
  user: {
    id: string;
    email: string;
    role: Role;
  };
}

interface RoomBody {
  room: {
    id: string;
    slug: string;
    language: string;
    interviewType: InterviewType;
    status: RoomStatus;
    latestEvaluation?: {
      id: string;
      score: number;
      timeComplexity: string;
      spaceComplexity: string;
    } | null;
  };
}

interface EvaluateBody {
  evaluation: {
    id: string;
    roomId: string;
    timeComplexity: string;
    spaceComplexity: string;
    score: number;
    feedbackJson: {
      summary: string;
      strengths: string[];
      bugs: string[];
    };
  };
}

describe('CodeSync AI API integration', () => {
  const app = createApp();

  beforeEach(() => {
    mockStore.users.length = 0;
    mockStore.rooms.length = 0;
    mockStore.snapshots.length = 0;
    mockStore.evaluations.length = 0;
    mockStore.generateContentMock.mockReset();
  });

  it('returns health status with helmet security headers and enforces CORS', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'codesync-server',
    });

    const forbiddenOrigin = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(forbiddenOrigin.status).toBe(403);
  });

  it('handles user registration, strict Zod validation, login, and /me', async () => {
    const badExtraField = await request(app).post('/api/auth/register').send({
      email: 'bad@codesync.ai',
      password: 'Password123',
      role: 'INTERVIEWER',
      unexpectedField: true,
    });
    expect(badExtraField.status).toBe(400);

    const registerRes = await request(app).post('/api/auth/register').send({
      email: 'Interviewer@CodeSync.ai',
      password: 'Password123',
      role: 'INTERVIEWER',
    });
    expect(registerRes.status).toBe(201);
    const registerBody = registerRes.body as AuthBody;
    expect(registerBody.user.email).toBe('interviewer@codesync.ai');
    expect(registerBody.user.role).toBe('INTERVIEWER');
    expect(registerBody.token.length).toBeGreaterThan(10);
    expect(registerBody.user).not.toHaveProperty('passwordHash');

    const duplicateRes = await request(app).post('/api/auth/register').send({
      email: 'interviewer@codesync.ai',
      password: 'Password123',
      role: 'INTERVIEWER',
    });
    expect(duplicateRes.status).toBe(409);

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'interviewer@codesync.ai',
      password: 'wrong-password',
    });
    expect(badLogin.status).toBe(401);

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'interviewer@codesync.ai',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    const loginBody = loginRes.body as AuthBody;

    const unauthMe = await request(app).get('/api/auth/me');
    expect(unauthMe.status).toBe(401);

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginBody.token}`);
    expect(meRes.status).toBe(200);
    expect((meRes.body as { user: { email: string } }).user.email).toBe('interviewer@codesync.ai');
  });

  it('manages room lifecycle and evaluates code via mocked @google/genai', async () => {
    const interviewerReg = await request(app).post('/api/auth/register').send({
      email: 'lead@codesync.ai',
      password: 'Password123',
      role: 'INTERVIEWER',
    });
    const candidateReg = await request(app).post('/api/auth/register').send({
      email: 'dev@codesync.ai',
      password: 'Password123',
      role: 'CANDIDATE',
    });

    const interviewerToken = (interviewerReg.body as AuthBody).token;
    const candidateToken = (candidateReg.body as AuthBody).token;

    const createRoomRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${interviewerToken}`)
      .send({ language: 'typescript', interviewType: 'PROCTORED_SCREEN' });

    expect(createRoomRes.status).toBe(201);
    const createdRoom = (createRoomRes.body as RoomBody).room;
    expect(createdRoom.slug).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(createdRoom.language).toBe('typescript');
    expect(createdRoom.interviewType).toBe('PROCTORED_SCREEN');
    expect(createdRoom.status).toBe('ACTIVE');

    const candidateFinishAttempt = await request(app)
      .patch(`/api/rooms/${createdRoom.slug}/finish`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(candidateFinishAttempt.status).toBe(403);

    const candidateEvaluateAttempt = await request(app)
      .post(`/api/rooms/${createdRoom.slug}/evaluate`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(candidateEvaluateAttempt.status).toBe(403);

    const emptyEvalRes = await request(app)
      .post(`/api/rooms/${createdRoom.slug}/evaluate`)
      .set('Authorization', `Bearer ${interviewerToken}`);
    expect(emptyEvalRes.status).toBe(400);

    mockStore.snapshots.push({
      id: crypto.randomUUID(),
      roomId: createdRoom.id,
      codeContent: 'export function twoSum(nums: number[], target: number) { return [0, 1]; }',
      createdAt: new Date(),
    });

    mockStore.generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        timeComplexity: 'O(n)',
        spaceComplexity: 'O(n)',
        score: 88,
        bugs: ['No maneja arreglos vacíos'],
        strengths: ['Tipado estricto y firma limpia'],
        summary: 'Solución clara con buen dominio de TypeScript.',
      }),
    });

    const finishRes = await request(app)
      .patch(`/api/rooms/${createdRoom.slug}/finish`)
      .set('Authorization', `Bearer ${interviewerToken}`);
    expect(finishRes.status).toBe(200);
    expect((finishRes.body as RoomBody).room.status).toBe('FINISHED');

    const evalRes = await request(app)
      .post(`/api/rooms/${createdRoom.slug}/evaluate`)
      .set('Authorization', `Bearer ${interviewerToken}`);
    expect(evalRes.status).toBe(201);

    const evalBody = evalRes.body as EvaluateBody;
    expect(evalBody.evaluation.score).toBe(88);
    expect(evalBody.evaluation.timeComplexity).toBe('O(n)');
    expect(evalBody.evaluation.spaceComplexity).toBe('O(n)');
    expect(evalBody.evaluation.feedbackJson.strengths).toContain('Tipado estricto y firma limpia');
    expect(mockStore.generateContentMock).toHaveBeenCalledTimes(1);

    const getRoomRes = await request(app)
      .get(`/api/rooms/${createdRoom.slug}`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(getRoomRes.status).toBe(200);
    const reloadedRoom = (getRoomRes.body as RoomBody).room;
    expect(reloadedRoom.status).toBe('FINISHED');
    expect(reloadedRoom.latestEvaluation?.score).toBe(88);
  });
});
