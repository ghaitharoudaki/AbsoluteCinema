import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { timeAgo } from '../lib/library'
import Avatar from './Avatar'

interface Notice {
  kind: 'follow' | 'like' | 'reply' | 'recommend' | 'release'
  at: string
  username: string
  display_name: string | null
  avatar_url: string | null
  title: string | null
  detail: string | null
  following_back: boolean | null
  unread: boolean
}

/** Bell with an unread count; opening it lists follows, likes and replies and marks them seen. */
export default function NotificationBell({ className }: { className: string }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const { pathname } = useLocation()

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: Notice[]; unread: number }>('notifications')
      setItems(data.items)
      setUnread(data.unread)
      setLoaded(true)
    } catch {
      // Notifications are a nicety; stay quiet if they fail.
    }
  }, [])

  // Check on each page change, and every two minutes while the tab is visible.
  useEffect(() => {
    void load()
    setOpen(false)
  }, [load, pathname])
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 120000)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && unread > 0) {
      setUnread(0)
      api('notifications/seen', { method: 'PUT' }).catch(() => {})
    }
  }

  const line = (n: Notice) => {
    const who = <strong className="font-semibold text-ink">{n.display_name || n.username}</strong>
    if (n.kind === 'follow') return <>{who} followed you{n.following_back ? '' : '. Tap to follow back.'}</>
    if (n.kind === 'like') return <>{who} liked your rating of <strong className="font-semibold text-ink">{n.title}</strong></>
    if (n.kind === 'release') return <><strong className="font-semibold text-ink">{n.title}</strong> is out now. You asked to be reminded.</>
    if (n.kind === 'recommend') return <>{who} recommended <strong className="font-semibold text-ink">{n.title}</strong>{n.detail ? `: “${n.detail}”` : ''}</>
    return <>{who} replied on <strong className="font-semibold text-ink">{n.title}</strong>: “{n.detail}”</>
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
        className={`${className} relative`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20a2 2 0 004 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-on-brand tabular" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Notifications"
          className="toast-in fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-50 max-h-[70dvh] overflow-y-auto rounded-2xl border border-line bg-surface shadow-dialog sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <p className="sticky top-0 border-b border-line bg-surface px-4 py-3 font-display text-xl font-extrabold">Notifications</p>
          {!loaded ? (
            <p className="px-4 py-6 text-sm text-ink-muted">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-muted">Nothing yet. Follows, likes and replies show up here.</p>
          ) : (
            <ul>
              {items.map((n, i) => (
                <li key={i} className={`border-b border-line last:border-b-0 ${n.unread ? 'bg-brand/5' : ''}`}>
                  <Link to={`/profile/${n.username}`} className="flex gap-3 px-4 py-3 text-sm hover:bg-raised">
                    <Avatar url={n.avatar_url} name={n.display_name || n.username} className="h-9 w-9 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-ink-muted">{line(n)}</span>
                      <span className="mt-0.5 block text-xs text-ink-muted">{n.at ? timeAgo(n.at) : ''}</span>
                    </span>
                    {n.unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="New" />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
