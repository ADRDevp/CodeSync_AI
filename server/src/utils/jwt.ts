import { userRoleSchema, type UserRole } from '@codesync/shared';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';

const jwtPayloadSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
  role: userRoleSchema,
});

export interface JwtUserClaims {
  id: string;
  email: string;
  role: UserRole;
}

export function signAccessToken(user: JwtUserClaims): string {
  const options: SignOptions = {
    subject: user.id,
    expiresIn: env.JWT_EXPIRES_IN as Exclude<SignOptions['expiresIn'], undefined>,
  };

  return jwt.sign(
    {
      email: user.email,
      role: user.role,
    },
    env.JWT_SECRET,
    options,
  );
}

export function verifyAccessToken(token: string): JwtUserClaims {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  const payload = jwtPayloadSchema.parse(decoded);

  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
  };
}
