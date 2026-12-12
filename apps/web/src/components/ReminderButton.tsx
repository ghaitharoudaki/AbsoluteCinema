import { useEffect, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { useToast } from '../lib/Toast'

/** "Remind me" for titles that aren't out yet: a notification arrives on release day. */
export default function ReminderButton({ movieId, title, releaseDate, ensureMovieId }: { movieId: string | null; title: string; releaseDate: string; ensureMovieId: () => Promise<string> }) {
  const toast = useToast()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!movieId) return
    api<{ on: boolean }>(`reminders?movie_id=${movieId}`)
      .then(({ on: value }) => setOn(value))
      .catch(() => {})
  }, [movieId])

  const when = new Date(`${releaseDate}T00:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

  const toggle = async () => {
    setBusy(true)
    try {
      if (on && movieId) {
        await api(`reminders/${movieId}`, { method: 'DELETE' })
        setOn(false)
        toast('Reminder removed')
      } else {
        const id = movieId ?? (await ensureMovieId())
        await api('reminders', { method: 'PUT', body: { movie_id: id, release_date: releaseDate } })
        setOn(true)
        toast(`We’ll remind you when ${title} comes out on ${when}`)
      }
    } catch (error) {
      toast(errorMessage(error, 'That didn’t save. Try again.'), { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={on}
      title={`Out ${when}`}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-60 ${
        on ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line text-ink hover:border-ink-muted'
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20a2 2 0 004 0" />
      </svg>
      {on ? `Reminder set for ${when}` : 'Remind me'}
    </button>
  )
}
