import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { useAuth } from './AuthContext'

export interface MyProfile {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  is_private: boolean
}

export interface MyStats {
  ratings: number
  following: number
}

interface MeContextType {
  me: MyProfile | null
  /** Call after saving the profile or photo so the nav updates at once. */
  setMe: (profile: MyProfile) => void
  /** How many titles you've logged and people you follow; null until loaded. */
  stats: MyStats | null
  /** Re-read the profile and stats, e.g. after logging a title. */
  refresh: () => void
}

const MeContext = createContext<MeContextType>({ me: null, setMe: () => {}, stats: null, refresh: () => {} })

export function useMe() {
  return useContext(MeContext)
}

export function MeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [me, setMe] = useState<MyProfile | null>(null)
  const [stats, setStats] = useState<MyStats | null>(null)

  const refresh = useCallback(() => {
    if (!user) return
    api<{ profile: MyProfile; stats?: MyStats }>('me')
      .then(({ profile, stats: counts }) => {
        setMe(profile)
        if (counts) setStats(counts)
      })
      .catch((error) => console.error('Profile lookup failed:', error))
  }, [user])

  useEffect(() => {
    refresh()
  }, [refresh])

  return <MeContext.Provider value={{ me, setMe, stats, refresh }}>{children}</MeContext.Provider>
}
