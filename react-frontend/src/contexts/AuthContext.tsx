import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { authApi, type TwoFactorSetup, type User } from '../api/client'

/** Résultat d'une tentative de connexion : connecté, ou étape de double authentification à franchir. */
export type LoginOutcome =
  | { etape: 'connecte'; user: User; codesSecours?: string[] }
  | { etape: 'code'; message: string }
  | { etape: 'mise_en_place'; setup: TwoFactorSetup; message: string }

interface AuthContextValue {
  user: User | null
  loading: boolean
  login: (email: string, password: string, code?: string) => Promise<LoginOutcome>
  logout: () => Promise<void>
  setUser: (u: User | null) => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const loadUser = useCallback(async () => {
    const token = localStorage.getItem('token')
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const u = await authApi.user()
      setUser(u)
    } catch {
      localStorage.removeItem('token')
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadUser()
  }, [loadUser])

  useEffect(() => {
    const onSessionExpired = () => setUser(null)
    window.addEventListener('s2g:session-expired', onSessionExpired)
    return () => window.removeEventListener('s2g:session-expired', onSessionExpired)
  }, [])

  const login = useCallback(async (email: string, password: string, code?: string): Promise<LoginOutcome> => {
    const res = await authApi.login(email, password, code)
    if (res.two_factor === 'code') return { etape: 'code', message: res.message }
    if (res.two_factor === 'setup') return { etape: 'mise_en_place', setup: res.setup, message: res.message }
    localStorage.setItem('token', res.token)
    // Avec des codes de secours à montrer, l'entrée dans l'application attend que l'utilisateur les ait notés.
    if (!res.recovery_codes?.length) setUser(res.user)
    return { etape: 'connecte', user: res.user, codesSecours: res.recovery_codes }
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      localStorage.removeItem('token')
      setUser(null)
    }
  }, [])

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('token')
    if (!token) {
      setUser(null)
      return
    }
    try {
      const u = await authApi.user()
      setUser(u)
    } catch {
      localStorage.removeItem('token')
      setUser(null)
    }
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, setUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
