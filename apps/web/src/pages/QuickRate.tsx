import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { ensureMovieInDb } from '../lib/movies'
import { useToast } from '../lib/Toast'
import { usePageTitle } from '../lib/usePageTitle'
import { toSearchResult, type PosterItem } from '../components/PosterRail'

type Kind = 'movie' | 'tv'
const SKIP_KEY = 'ac.quickRateSkipped'
const DECADES = ['', '2020', '2010', '2000', '1990', '1980', '1970']

function loadSkipped(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SKIP_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
function saveSkipped(set: Set<string>) {
  try {
    localStorage.setItem(SKIP_KEY, JSON.stringify([...set].slice(-3000)))
  } catch {
    // Storage blocked: skips just won't be remembered.
  }
}

/**
 * Catch up on everything you've already watched: one poster at a time from the titles most people
 * have seen, tap a score (or press 1–9, 0 = 10) and the next one appears. Saving happens in the background.
 */
export default function QuickRate() {
  usePageTitle('Quick rate')
  const toast = useToast()
  const [kind, setKind] = useState<Kind>('movie')
  const [decade, setDecade] = useState('')
  const [deck, setDeck] = useState<PosterItem[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [exhausted, setExhausted] = useState(false)
  const [rated, setRated] = useState(0)
  const [lastScore, setLastScore] = useState<number | null>(null)
  const skippedRef = useRef<Set<string>>(loadSkipped())
  const seenRef = useRef<Set<string>>(new Set())

  const key = (item: PosterItem) => `${item.media_type}:${item.tmdb_id}`

  const loadPage = useCallback(
    async (nextPage: number, reset: boolean) => {
      setLoading(true)
      try {
        const { items } = await api<{ items: PosterItem[] }>(`quick-rate?type=${kind}&page=${nextPage}${decade ? `&decade=${decade}` : ''}`)
        const fresh = items.filter((item) => !skippedRef.current.has(key(item)) && !seenRef.current.has(key(item)))
        fresh.forEach((item) => seenRef.current.add(key(item)))
        setDeck((current) => (reset ? fresh : [...current, ...fresh]))
        setPage(nextPage)
        if (items.length === 0) setExhausted(true)
        // A page that was all already-rated or skipped: keep going.
        else if (fresh.length === 0 && nextPage < 250) void loadPage(nextPage + 1, false)
      } catch (error) {
        toast(errorMessage(error, 'Titles didn’t load. Try again.'), { tone: 'error' })
      } finally {
        setLoading(false)
      }
    },
    [kind, decade, toast],
  )

  useEffect(() => {
    seenRef.current = new Set()
    setExhausted(false)
    setDeck([])
    void loadPage(1, true)
  }, [kind, decade]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = deck[0]

  // Keep a few titles queued so the next poster is always ready.
  useEffect(() => {
    if (!loading && !exhausted && deck.length > 0 && deck.length < 6) void loadPage(page + 1, false)
  }, [deck.length, loading, exhausted, page, loadPage])

  const advance = () => setDeck((list) => list.slice(1))

  const rate = (score: number) => {
    if (!current) return
    const item = current
    advance()
    setRated((n) => n + 1)
    setLastScore(score)
    ;(async () => {
      try {
        const movieId = await ensureMovieInDb(toSearchResult(item))
        await api('ratings', { method: 'POST', body: { movie_id: movieId, rating: score, date_type: 'unknown', is_private: false } })
      } catch (error) {
        setRated((n) => n - 1)
        toast(errorMessage(error, `${item.title} didn’t save.`), { tone: 'error' })
      }
    })()
  }

  const skip = () => {
    if (!current) return
    skippedRef.current.add(key(current))
    saveSkipped(skippedRef.current)
    advance()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || document.querySelector('[role="dialog"]')) return
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault()
        rate(event.key === '0' ? 10 : Number(event.key))
      } else if (event.key === 's' || event.key === 'ArrowRight') {
        event.preventDefault()
        skip()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const chip = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${active ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`

  return (
    <div className="mx-auto max-w-xl px-4 py-8 sm:px-6">
      <header className="hero-in text-center">
        <h1 className="font-display text-[clamp(2.5rem,7vw,4rem)] font-black uppercase leading-[0.9]">Quick rate</h1>
        <p className="mt-3 text-ink-muted">Catch up on everything you’ve already seen. Tap a score and the next one appears. Haven’t seen it? Skip.</p>
      </header>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <div role="radiogroup" aria-label="Type" className="inline-flex gap-1 rounded-full bg-raised p-1">
          {(['movie', 'tv'] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value)} className={chip(kind === value)}>
              {value === 'movie' ? 'Films' : 'Series'}
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="qr-decade">Decade</label>
        <select
          id="qr-decade"
          value={decade}
          onChange={(event) => setDecade(event.target.value)}
          className="min-h-11 rounded-full border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink focus:border-brand focus:outline-none"
        >
          {DECADES.map((d) => (
            <option key={d} value={d}>{d ? `${d}s` : 'Any decade'}</option>
          ))}
        </select>
      </div>

      <p className="mt-4 min-h-5 text-center text-sm font-semibold text-brand tabular" role="status" aria-live="polite">
        {rated > 0 ? `${rated} rated this session${lastScore ? `, last one ${lastScore}/10` : ''}` : ''}
      </p>

      {current ? (
        <section aria-label={`Rate ${current.title}`} className="mt-4">
          <div key={key(current)} className="spotlight-in mx-auto w-[min(68vw,260px)]">
            <div className="aspect-[2/3] overflow-hidden rounded-2xl bg-raised shadow-dialog">
              {current.poster_path && <img src={`https://image.tmdb.org/t/p/w500${current.poster_path}`} alt="" className="h-full w-full object-cover" />}
            </div>
          </div>
          <h2 className="mt-4 text-center font-display text-3xl font-extrabold leading-tight">{current.title}</h2>
          <p className="text-center text-sm text-ink-muted">{current.release_year ?? 'Year unknown'}{current.media_type === 'tv' ? ', series' : ''}</p>

          <div className="mt-5 grid grid-cols-5 gap-2" role="group" aria-label="Your score out of 10">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((score) => (
              <button
                key={score}
                type="button"
                onClick={() => rate(score)}
                aria-label={`Rate ${score} out of 10`}
                className="h-12 rounded-xl border border-line bg-surface font-display text-xl font-extrabold tabular transition-colors hover:border-brand hover:bg-brand hover:text-on-brand"
              >
                {score}
              </button>
            ))}
          </div>
          <button type="button" onClick={skip} className="mt-3 w-full rounded-xl border border-dashed border-line py-3 text-sm font-semibold text-ink-muted hover:border-ink-muted hover:text-ink">
            Haven’t seen it
          </button>
          <p className="mt-3 hidden text-center text-xs text-ink-muted md:block">Keyboard: 1–9 to rate, 0 for 10, S to skip.</p>
        </section>
      ) : loading ? (
        <div className="mx-auto mt-6 w-[min(68vw,260px)]" aria-busy="true">
          <div className="skeleton aspect-[2/3] rounded-2xl" />
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
          <p className="font-display text-2xl font-extrabold">You’re all caught up</p>
          <p className="mt-1 text-sm text-ink-muted">Try another decade or switch to {kind === 'movie' ? 'series' : 'films'}.</p>
          <Link to="/library" className="inline-flex min-h-11 items-center mt-4 rounded-full bg-brand px-5 py-2 text-sm font-bold text-on-brand hover:bg-brand-hover">
            See your library
          </Link>
        </div>
      )}
    </div>
  )
}
