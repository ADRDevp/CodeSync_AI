import { z } from 'zod';
import {
  DEFAULT_INTERVIEW_TYPE,
  DEFAULT_LANGUAGE,
  INTERVIEW_TYPES,
  ROOM_STATUSES,
  SUPPORTED_LANGUAGES,
  USER_ROLES,
} from './constants.js';

export const userRoleSchema = z.enum(USER_ROLES);
export const roomStatusSchema = z.enum(ROOM_STATUSES);
export const supportedLanguageSchema = z.enum(SUPPORTED_LANGUAGES);
export const interviewTypeSchema = z.enum(INTERVIEW_TYPES);

export const registerRequestSchema = z
  .object({
    email: z.email('Correo electrónico inválido').trim().toLowerCase(),
    password: z
      .string()
      .min(8, 'La contraseña debe tener al menos 8 caracteres')
      .max(128, 'La contraseña no puede superar los 128 caracteres'),
    role: userRoleSchema.default('CANDIDATE'),
  })
  .strict();

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z
  .object({
    email: z.email('Correo electrónico inválido').trim().toLowerCase(),
    password: z
      .string()
      .min(1, 'La contraseña es obligatoria')
      .max(128, 'La contraseña no puede superar los 128 caracteres'),
  })
  .strict();

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const createRoomRequestSchema = z
  .object({
    language: supportedLanguageSchema.default(DEFAULT_LANGUAGE),
    interviewType: interviewTypeSchema.default(DEFAULT_INTERVIEW_TYPE),
  })
  .strict();

export type CreateRoomRequest = z.infer<typeof createRoomRequestSchema>;

export const roomSlugParamSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(4, 'El código de sala debe tener al menos 4 caracteres')
      .max(32, 'El código de sala no puede superar los 32 caracteres')
      .regex(
        /^[a-z0-9-]+$/,
        'El código de sala solo puede contener letras minúsculas, números y guiones',
      ),
  })
  .strict();

export type RoomSlugParams = z.infer<typeof roomSlugParamSchema>;

export const aiFeedbackSchema = z.object({
  summary: z.string().trim().min(1),
  strengths: z.array(z.string()),
  bugs: z.array(z.string()),
});

export const codeEvaluationResultSchema = z.object({
  timeComplexity: z.string().trim().min(1),
  spaceComplexity: z.string().trim().min(1),
  score: z.number().int().min(0).max(100),
  bugs: z.array(z.string()),
  strengths: z.array(z.string()),
  summary: z.string().trim().min(1),
});

export type CodeEvaluationResult = z.infer<typeof codeEvaluationResultSchema>;
