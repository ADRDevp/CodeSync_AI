export * from './constants.js';
export * from './schemas.js';
export * from './socket.js';

import type { InterviewType, RoomStatus, UserRole } from './constants.js';

export type ISODateString = string;

export interface UserDTO {
  id: string;
  email: string;
  role: UserRole;
  createdAt: ISODateString;
}

export interface RoomDTO {
  id: string;
  slug: string;
  language: string;
  interviewType: InterviewType;
  status: RoomStatus;
  createdById: string;
  createdAt: ISODateString;
}

export interface SessionSnapshotDTO {
  id: string;
  roomId: string;
  codeContent: string;
  createdAt: ISODateString;
}

export interface AiFeedback {
  summary: string;
  strengths: string[];
  bugs: string[];
}

export interface AiEvaluationDTO {
  id: string;
  roomId: string;
  timeComplexity: string;
  spaceComplexity: string;
  score: number;
  feedbackJson: AiFeedback;
  createdAt: ISODateString;
}

export interface RoomCreatorDTO {
  id: string;
  email: string;
  role: UserRole;
}

export interface RoomDetailDTO extends RoomDTO {
  latestSnapshot: SessionSnapshotDTO | null;
  latestEvaluation: AiEvaluationDTO | null;
  createdBy: RoomCreatorDTO;
}

export interface AuthResponse {
  token: string;
  user: UserDTO;
}

export interface MeResponse {
  user: UserDTO;
}

export interface CreateRoomResponse {
  room: RoomDTO;
}

export interface GetRoomResponse {
  room: RoomDetailDTO;
}

export interface FinishRoomResponse {
  room: RoomDTO;
}

export interface EvaluateRoomResponse {
  evaluation: AiEvaluationDTO;
}

export interface ListRoomsResponse {
  rooms: RoomDTO[];
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
  };
}

export interface HealthResponse {
  status: 'ok';
  service: 'codesync-server';
  timestamp: ISODateString;
}
