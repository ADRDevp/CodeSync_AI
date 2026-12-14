import type {
  ApiErrorResponse,
  AuthResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  EvaluateRoomResponse,
  FinishRoomResponse,
  GetRoomResponse,
  ListRoomsResponse,
  LoginRequest,
  MeResponse,
  RegisterRequest,
} from '@codesync/shared';

const TOKEN_STORAGE_KEY = 'codesync_token';
const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, details?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }

  const errorObj = value.error;
  if (typeof errorObj !== 'object' || errorObj === null) {
    return false;
  }

  return (
    'code' in errorObj &&
    typeof errorObj.code === 'string' &&
    'message' in errorObj &&
    typeof errorObj.message === 'string'
  );
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getStoredToken();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  const text = await response.text();
  let parsedBody: unknown = null;

  if (text.length > 0) {
    try {
      parsedBody = JSON.parse(text) as unknown;
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    if (isApiErrorResponse(parsedBody)) {
      throw new ApiClientError(
        response.status,
        parsedBody.error.code,
        parsedBody.error.message,
        parsedBody.error.details,
      );
    }

    throw new ApiClientError(
      response.status,
      'HTTP_ERROR',
      response.statusText || 'Request failed',
    );
  }

  return parsedBody as T;
}

export function registerApi(payload: RegisterRequest): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginApi(payload: LoginRequest): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getMeApi(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/auth/me');
}

export function listRoomsApi(): Promise<ListRoomsResponse> {
  return apiFetch<ListRoomsResponse>('/api/rooms');
}

export function createRoomApi(payload: CreateRoomRequest): Promise<CreateRoomResponse> {
  return apiFetch<CreateRoomResponse>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getRoomApi(slug: string): Promise<GetRoomResponse> {
  return apiFetch<GetRoomResponse>(`/api/rooms/${encodeURIComponent(slug)}`);
}

export function finishRoomApi(slug: string): Promise<FinishRoomResponse> {
  return apiFetch<FinishRoomResponse>(`/api/rooms/${encodeURIComponent(slug)}/finish`, {
    method: 'PATCH',
  });
}

export function evaluateRoomApi(slug: string): Promise<EvaluateRoomResponse> {
  return apiFetch<EvaluateRoomResponse>(`/api/rooms/${encodeURIComponent(slug)}/evaluate`, {
    method: 'POST',
  });
}
