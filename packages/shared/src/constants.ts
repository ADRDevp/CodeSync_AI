export const USER_ROLES = ['INTERVIEWER', 'CANDIDATE'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ROOM_STATUSES = ['ACTIVE', 'FINISHED'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const SUPPORTED_LANGUAGES = ['javascript', 'typescript', 'python', 'java', 'cpp'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: SupportedLanguage = 'javascript';

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  java: 'Java',
  cpp: 'C++',
};

export const INTERVIEW_TYPES = ['CODE_ONLY', 'LIVE_VIDEO', 'PROCTORED_SCREEN'] as const;
export type InterviewType = (typeof INTERVIEW_TYPES)[number];

export const DEFAULT_INTERVIEW_TYPE: InterviewType = 'LIVE_VIDEO';

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  CODE_ONLY: 'Solo Código',
  LIVE_VIDEO: 'Entrevista con Cámara',
  PROCTORED_SCREEN: 'Entrevista Supervisada con Pantalla',
};
