import type { LoginRequest, RegisterRequest, UserDTO } from '@codesync/shared';
import { createContext } from 'react';

export interface AuthContextValue {
  user: UserDTO | null;
  token: string | null;
  isLoading: boolean;
  login: (payload: LoginRequest) => Promise<UserDTO>;
  register: (payload: RegisterRequest) => Promise<UserDTO>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
