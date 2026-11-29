import { useEffect, useState } from 'react'
import { api } from './api'
import { useMe } from './MeContext'
import type { Person } from '../components/PersonRow'

/** Your followers and the people you follow, merged and sorted by name. Null while loading. */
export function useFriends(enabled = true) {
  const { me } = useMe()
  const [people, setPeople] = useState<Person[] | null>(null)

  useEffect(() => {
    if (!enabled || !me || people) return
    const base = `profiles/${encodeURIComponent(me.username)}`
    Promise.all([api<{ people: Person[] }>(`${base}/followers`), api<{ people: Person[] }>(`${base}/following`)])
      .then(([followers, following]) => {
        const all = new Map<string, Person>()
        ;[...followers.people, ...following.people].forEach((p) => all.set(p.id, p))
        setPeople([...all.values()].sort((a, b) => (a.display_name || a.username).localeCompare(b.display_name || b.username)))
      })
      .catch(() => setPeople([]))
  }, [enabled, me, people])

  return people
}

/** Fired after you read or send messages, so the header badge updates at once. */
export const MESSAGES_CHANGED = 'ac:messages-changed'
export const announceMessagesChanged = () => window.dispatchEvent(new Event(MESSAGES_CHANGED))
