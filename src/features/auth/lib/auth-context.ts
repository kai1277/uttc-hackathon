import { createContext } from 'react'
import type { AuthSessionManager } from './session-manager'

export const AuthContext = createContext<AuthSessionManager | null>(null)
