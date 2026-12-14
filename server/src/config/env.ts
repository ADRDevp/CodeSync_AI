import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const rootEnvPath = path.resolve(import.meta.dirname, '../../../.env');
dotenv.config({ path: rootEnvPath });

const originListSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim().replace(/\/+$/, ''))
      .filter((item) => item.length > 0),
  )
  .refine(
    (origins) => origins.length > 0 && origins.every((origin) => z.url().safeParse(origin).success),
    'CLIENT_ORIGIN must contain one or more valid URLs separated by commas',
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  CLIENT_ORIGIN: originListSchema.default(['http://localhost:5173']),
  JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters long'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  GEMINI_API_KEY: z.string().trim().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');
  console.error(`Invalid environment variables (loaded from ${rootEnvPath}):\n${details}`);
  process.exit(1);
}

export const env = parsed.data;
export const allowedOrigins: readonly string[] = env.CLIENT_ORIGIN;
export type Env = typeof env;
