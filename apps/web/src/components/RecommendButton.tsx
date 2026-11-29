import { useEffect, useState } from 'react'
import Dialog, { CloseButton } from './Dialog'
import Avatar from './Avatar'
import type { Person } from './PersonRow'
import { api, errorMessage } from '../lib/api'
import { useMe } from '../lib/MeContext'
import { useToast } from '../lib/Toast'

/** "Recommend" on a title page: pick followers or people you follow, add a note, send. */
export default function RecommendButton({ movieId, title, ensureMovieId }: { movieId: string | null; title: string; ensureMovieId: () => Promise<string> }) {
  const { me } = useMe()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open || !me || people) return
    const base = `profiles/${encodeURIComponent(me.username)}`
    Promise.all([api<{ people: Person[] }>(`${base}/followers`), api<{ people: Person[] }>(`${base}/following`)])
      .then(([followers, following]) => {
        const all = new Map<string, Person>()
        ;[...followers.people, ...following.people].forEach((p) => all.set(p.id, p))
        setPeople([...all.values()].sort((a, b) => (a.display_name || a.username).localeCompare(b.display_name || b.username)))
      })
      .catch(() => setPeople([]))
  }, [open, me, people])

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
      toast(sent === 1 ? `Recommended ${title} to 1 person` : `Recommended ${title} to ${sent} people`)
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
      <button type="button" onClick={() => setOpen(true)} className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink-muted">
        Recommend
      </button>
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
                    className="w-full rounded-full border border-line bg-raised px-4 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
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
                    placeholder="Why they’ll love it"
                    className="mt-1.5 w-full rounded-xl border border-line bg-raised px-3.5 py-2.5 text-sm font-normal text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                </label>
              </>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
            <button type="button" onClick={close} className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted hover:bg-raised hover:text-ink">Cancel</button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={chosen.size === 0 || sending}
              className="rounded-full bg-brand px-5 py-2 text-sm font-bold text-on-brand hover:bg-brand-hover disabled:opacity-50"
            >
              {sending ? 'Sending…' : chosen.size > 0 ? `Send to ${chosen.size}` : 'Send'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
