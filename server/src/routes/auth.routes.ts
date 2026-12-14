import {
  loginRequestSchema,
  registerRequestSchema,
  type AuthResponse,
  type MeResponse,
} from '@codesync/shared';
import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createUser, findUserByEmail, findUserById } from '../repositories/user.repository.js';
import { AppError } from '../utils/errors.js';
import { signAccessToken } from '../utils/jwt.js';

export const authRouter = Router();

const BCRYPT_SALT_ROUNDS = 10;

authRouter.post('/register', async (req: Request, res: Response<AuthResponse>) => {
  const input = registerRequestSchema.parse(req.body);
  const existing = await findUserByEmail(input.email);

  if (existing) {
    throw new AppError(409, 'Email is already registered', 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);
  const user = await createUser({
    email: input.email,
    passwordHash,
    role: input.role,
  });

  const token = signAccessToken(user);
  res.status(201).json({ token, user });
});

authRouter.post('/login', async (req: Request, res: Response<AuthResponse>) => {
  const input = loginRequestSchema.parse(req.body);
  const userRecord = await findUserByEmail(input.email);

  if (!userRecord) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await bcrypt.compare(input.password, userRecord.passwordHash);
  if (!passwordMatches) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const user = {
    id: userRecord.id,
    email: userRecord.email,
    role: userRecord.role,
    createdAt: userRecord.createdAt.toISOString(),
  };

  const token = signAccessToken(user);
  res.status(200).json({ token, user });
});

authRouter.get('/me', requireAuth, async (req: Request, res: Response<MeResponse>) => {
  if (!req.user) {
    throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
  }

  const user = await findUserById(req.user.id);
  if (!user) {
    throw new AppError(401, 'User account no longer exists', 'UNAUTHORIZED');
  }

  res.status(200).json({ user });
});
