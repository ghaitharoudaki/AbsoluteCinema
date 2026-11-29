import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { MESSAGES_CHANGED } from '../lib/friends'

/** Header link to your chats, with an unread count. Checks on page change and every 30 s while visible. */
export default function MessagesButton({ className }: { className: string }) {
  const { pathname } = useLocation()
  const [unread, setUnread] = useState(0)

  const load = useCallback(() => {
    api<{ unread: number }>('messages/unread')
      .then(({ unread: n }) => setUnread(n))
      .catch(() => {})
  }, [])

  useEffect(() => load(), [load, pathname])
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 30000)
    window.addEventListener(MESSAGES_CHANGED, load)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(MESSAGES_CHANGED, load)
    }
  }, [load])

  return (
    <Link to="/messages" aria-label={unread > 0 ? `Messages, ${unread} unread` : 'Messages'} className={`relative ${className}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinejoin="round" d="M4 5h16v11H9l-5 4z" />
      </svg>
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-on-brand tabular" aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  )
}
