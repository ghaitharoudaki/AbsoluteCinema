import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Dialog, { CloseButton } from './Dialog'
import Avatar from './Avatar'
import { api, errorMessage } from '../lib/api'
import { announceMessagesChanged, useFriends } from '../lib/friends'
import { useToast } from '../lib/Toast'

/** "Recommend" on a title page: pick followers or people you follow, add a note, send. */
export default function RecommendButton({ movieId, title, ensureMovieId, compact = false }: { movieId: string | null; title: string; ensureMovieId: () => Promise<string>; compact?: boolean }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  const people = useFriends(open)

  const close = () => {
    setOpen(false)
    setChosen(new Set())
    setNote('')
    setQuery('')
  }

  const toggle = (id: string) =>
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const send = async () => {
    if (chosen.size === 0) return
    setSending(true)
    try {
      const id = movieId ?? (await ensureMovieId())
      const { sent } = await api<{ sent: number }>('recommend', { method: 'POST', body: { movie_id: id, to: [...chosen], note: note.trim() || null } })
      const only = chosen.size === 1 ? people?.find((p) => chosen.has(p.id)) : undefined
      announceMessagesChanged()
      toast(sent === 1 ? `Sent ${title} to ${only ? only.display_name || only.username : '1 person'}` : `Sent ${title} to ${sent} people`, {
        action: only ? { label: 'Open chat', onClick: () => navigate(`/messages/${only.username}`) } : undefined,
      })
      close()
    } catch (error) {
      toast(errorMessage(error, 'That didn’t send. Try again.'), { tone: 'error' })
    } finally {
      setSending(false)
    }
  }

  const needle = query.trim().toLowerCase()
  const shown = (people ?? []).filter((p) => !needle || p.username.toLowerCase().includes(needle) || (p.display_name ?? '').toLowerCase().includes(needle))

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Send ${title} to a friend`}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink-muted transition-colors hover:bg-raised hover:text-ink"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />
          </svg>
          Send
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold text-ink transition-colors hover:border-ink-muted">
          Recommend
        </button>
      )}
      {open && (
        <Dialog onClose={close} title={`Recommend ${title}`}>
          <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <p className="min-w-0 truncate font-display text-2xl font-extrabold">Recommend {title}</p>
            <CloseButton onClick={close} />
          </div>
          <div className="space-y-3 p-5">
            {people === null ? (
              <div className="space-y-2" aria-busy="true">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-12 rounded-xl" />)}</div>
            ) : people.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
                You can recommend to your followers and people you follow. Find friends on the People page first.
              </p>
            ) : (
              <>
                {people.length > 6 && (
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search your followers and following"
                    aria-label="Search people"
                    className="min-h-11 w-full rounded-full border border-line-strong bg-raised px-4 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                )}
                <ul className="max-h-64 space-y-1 overflow-y-auto overscroll-contain" aria-label="Send to">
                  {shown.map((p) => {
                    const on = chosen.has(p.id)
                    return (
                      <li key={p.id}>
                        <label className={`flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 ${on ? 'bg-brand/10' : 'hover:bg-raised'}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[rgb(var(--brand))]" />
                          <Avatar url={p.avatar_url} name={p.display_name || p.username} className="h-8 w-8 text-xs" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{p.display_name || p.username}</span>
                            <span className="block truncate text-xs text-ink-muted">@{p.username}{p.follows_you ? ', follows you' : ''}</span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                <label className="block text-sm font-semibold">
                  Add a note <span className="font-normal text-ink-muted">(optional)</span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    rows={2}
                    placeholder="Why they’ll love it (goes in your chat)"
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 text-sm font-normal text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                </label>
              </>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
            <button type="button" onClick={close} className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-ink-muted hover:bg-raised hover:text-ink">Cancel</button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={chosen.size === 0 || sending}
              className="min-h-11 rounded-full bg-brand px-5 py-2 text-sm font-bold text-on-brand hover:bg-brand-hover disabled:opacity-50"
            >
              {sending ? 'Sending…' : chosen.size > 0 ? `Send to ${chosen.size}` : 'Send'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
