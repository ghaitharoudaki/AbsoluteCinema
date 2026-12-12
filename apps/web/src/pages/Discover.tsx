import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { useLogFlow } from '../lib/LogFlow'
import { useToast } from '../lib/Toast'
import { usePageTitle } from '../lib/usePageTitle'
import PosterRail, { type PosterItem } from '../components/PosterRail'
import BrowseFilters from '../components/BrowseFilters'

interface HomeData {
  featuredRow: (PosterItem & { id: string })[]
  recentRatings: { movie: PosterItem & { id: string } }[]
}

/** Rows served by /api/app/discover/:key (TMDB lists). */
const TMDB_ROWS = ['trending-movies', 'trending-tv', 'top-movies', 'top-tv', 'award-movies', 'award-tv'] as const
type TmdbRow = (typeof TMDB_ROWS)[number]
type Section = 'theaters' | 'picks' | 'because' | 'friends' | TmdbRow

const sections: Record<Section, { title: string; subtitle: string }> = {
  theaters: { title: 'In theaters this week', subtitle: 'New releases and the most watched films right now.' },
  picks: { title: 'Picked for you', subtitle: 'Drawn from the titles you rated highest and your Top 5. A fresh mix every visit.' },
  because: { title: 'Because you watched', subtitle: 'More like the last title you logged.' },
  'trending-movies': { title: 'Trending movies', subtitle: 'What everyone is watching on TMDB this week.' },
  'trending-tv': { title: 'Trending series', subtitle: 'The most talked-about shows on TMDB this week.' },
  'top-movies': { title: 'Top rated movies', subtitle: 'The highest-rated films on TMDB of all time.' },
  'top-tv': { title: 'Top rated series', subtitle: 'The highest-rated shows on TMDB of all time.' },
  'award-movies': { title: 'Award-winning movies', subtitle: 'Academy Award winners for Best Picture.' },
  'award-tv': { title: 'Award-winning series', subtitle: 'Emmy winners for Outstanding Drama, Comedy and Limited Series.' },
  friends: { title: 'Your friends are watching', subtitle: 'The latest titles logged by people who follow you.' },
}

/** Page order. */
const ORDER: Section[] = ['theaters', 'picks', 'because', 'trending-movies', 'trending-tv', 'top-movies', 'top-tv', 'award-movies', 'award-tv', 'friends']

type RowState = { items: PosterItem[]; loading: boolean; failed: boolean }
const emptyRows = () => Object.fromEntries(TMDB_ROWS.map((key) => [key, { items: [], loading: true, failed: false }])) as unknown as Record<TmdbRow, RowState>

export default function Discover() {
  const [params] = useSearchParams()
  const see = params.get('see') as Section | null
  const focus = see && see in sections ? see : null

  const { openTitle, openSearch, version } = useLogFlow()
  const toast = useToast()

  const [theaters, setTheaters] = useState<PosterItem[]>([])
  const [theatersLoading, setTheatersLoading] = useState(true)
  const [friends, setFriends] = useState<PosterItem[]>([])
  const [friendsLoading, setFriendsLoading] = useState(true)
  const [picks, setPicks] = useState<PosterItem[]>([])
  const [picksLoading, setPicksLoading] = useState(true)
  const [picksMessage, setPicksMessage] = useState<string | null>(null)
  const [picksCold, setPicksCold] = useState(false)
  const [rows, setRows] = useState<Record<TmdbRow, RowState>>(emptyRows)
  const [because, setBecause] = useState<{ title: string | null; items: PosterItem[]; loading: boolean }>({ title: null, items: [], loading: true })
  const hiddenRef = useRef<Set<number>>(new Set())
  // Start each visit somewhere new, so the row isn't the same every time you come back.
  const shuffleRef = useRef(Math.floor(Math.random() * 100000))

  usePageTitle(focus ? (focus === 'because' && because.title ? `Because you watched ${because.title}` : sections[focus].title) : 'Discover')

  const loadPicks = useCallback(async () => {
    setPicksLoading(true)
    setPicksMessage(null)
    try {
      const { picks: results, cold } = await api<{ picks: PosterItem[]; cold: boolean }>(`recommendations?shuffle=${shuffleRef.current}`)
      setPicks(results.filter((item) => !hiddenRef.current.has(item.tmdb_id)))
      setPicksCold(cold)
      if (results.length === 0) setPicksMessage('Nothing new to suggest right now. Rate a few more titles and check back.')
    } catch (error) {
      setPicksMessage(errorMessage(error, 'Picks didn’t load. Try Show other picks in a moment.'))
    } finally {
      setPicksLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api<HomeData>('home')
      .then((data) => {
        if (cancelled) return
        setFriends(Array.from(new Map(data.recentRatings.map((r) => [r.movie.id, r.movie])).values()))
        setTheaters((current) => (current.length ? current : data.featuredRow))
      })
      .catch((error) => console.error('Discover data error:', error))
      .finally(() => {
        if (cancelled) return
        setFriendsLoading(false)
        void loadPicks()
      })
    api<{ title: string | null; items: PosterItem[] }>('discover/because')
      .then((data) => !cancelled && setBecause({ ...data, loading: false }))
      .catch(() => !cancelled && setBecause({ title: null, items: [], loading: false }))
    return () => {
      cancelled = true
    }
  }, [loadPicks, version])

  // Shared TMDB rows: each loads on its own so one slow list doesn't hold up the page.
  useEffect(() => {
    let cancelled = false
    TMDB_ROWS.forEach((key) => {
      api<{ items: PosterItem[] }>(`discover/${key}`)
        .then(({ items }) => !cancelled && setRows((all) => ({ ...all, [key]: { items, loading: false, failed: false } })))
        .catch(() => !cancelled && setRows((all) => ({ ...all, [key]: { items: [], loading: false, failed: true } })))
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    fetch('/api/tmdb/boxoffice')
      .then((res) => (res.ok ? res.json() : { results: [] }))
      .then((data) => {
        if (data.results?.length) setTheaters(data.results)
      })
      .catch((error) => console.error(error))
      .finally(() => setTheatersLoading(false))
  }, [])

  const hidePick = (item: PosterItem, index: number) => {
    hiddenRef.current.add(item.tmdb_id)
    setPicks((list) => list.filter((pick) => pick.tmdb_id !== item.tmdb_id))
    api('recommendation-feedback', { method: 'POST', body: { tmdb_id: item.tmdb_id } }).catch((error) => console.error(error))
    toast(`${item.title} hidden from your picks`, {
      action: {
        label: 'Undo',
        onClick: () => {
          hiddenRef.current.delete(item.tmdb_id)
          setPicks((list) => [...list.slice(0, index), item, ...list.slice(index)])
          api(`recommendation-feedback/${item.tmdb_id}`, { method: 'DELETE' }).catch((error) => console.error(error))
        },
      },
    })
  }

  const refreshButton = (
    <button
      type="button"
      onClick={() => {
        shuffleRef.current += 1
        void loadPicks()
      }}
      disabled={picksLoading}
      className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-muted transition-colors hover:border-ink-muted hover:text-ink disabled:cursor-wait disabled:opacity-60"
    >
      {picksLoading ? 'Finding picks…' : 'Show other picks'}
    </button>
  )

  const tmdbRail = (key: TmdbRow): React.ComponentProps<typeof PosterRail> => ({
    ...sections[key],
    items: rows[key].items,
    loading: rows[key].loading,
    onOpen: openTitle,
    seeAllTo: `/discover?see=${key}`,
    emptyText: rows[key].failed ? 'This row didn’t load. Refresh the page to try again.' : 'Nothing here right now.',
  })

  const rails: Record<Section, React.ComponentProps<typeof PosterRail>> = {
    theaters: {
      ...sections.theaters,
      items: theaters,
      loading: theatersLoading,
      showScore: true,
      onOpen: openTitle,
      seeAllTo: '/discover?see=theaters',
      emptyText: 'Nothing to show yet. Current releases appear here once the movie database connects.',
    },
    picks: {
      ...sections.picks,
      subtitle: picksCold ? 'Trending this week. Rate a few titles and this row learns your taste.' : sections.picks.subtitle,
      items: picks,
      loading: picksLoading,
      onOpen: openTitle,
      onHide: hidePick,
      action: refreshButton,
      seeAllTo: '/discover?see=picks',
      emptyText: picksMessage ?? 'Rate a few titles or set your Top 5 to get picks here.',
      footer: picksMessage && picks.length > 0 ? <p className="mt-3 text-sm text-ink-muted">{picksMessage}</p> : undefined,
    },
    because: {
      title: because.title ? `Because you watched ${because.title}` : sections.because.title,
      subtitle: sections.because.subtitle,
      items: because.items,
      loading: because.loading,
      onOpen: openTitle,
      seeAllTo: '/discover?see=because',
      emptyText: because.title ? 'Nothing new to suggest from that one yet.' : 'Log a film or series and suggestions like it show up here.',
    },
    'trending-movies': tmdbRail('trending-movies'),
    'trending-tv': tmdbRail('trending-tv'),
    'top-movies': tmdbRail('top-movies'),
    'top-tv': tmdbRail('top-tv'),
    'award-movies': tmdbRail('award-movies'),
    'award-tv': tmdbRail('award-tv'),
    friends: {
      ...sections.friends,
      items: friends,
      loading: friendsLoading,
      onOpen: openTitle,
      seeAllTo: '/discover?see=friends',
      emptyText: 'Nothing shared with you yet. Titles show here when people who follow you log them.',
    },
  }

  if (focus) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <Link to="/discover" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 6l-6 6 6 6" /></svg>
          Discover
        </Link>
        <div className="mt-4">
          <PosterRail {...rails[focus]} layout="grid" headingLevel="h1" />
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-6 sm:px-6 md:space-y-14 md:py-10">
      <header className="hero-in">
        <h1 className="font-display text-[clamp(3rem,8vw,5.5rem)] font-black uppercase leading-[0.85]">Discover</h1>
        <p className="mt-3 max-w-lg text-ink-muted">What’s out now, what fits your taste, what’s trending and what won the big awards.</p>
      </header>
      {/* Search right on the page, not only behind the header icon */}
      <button
        type="button"
        onClick={openSearch}
        className="flex h-12 w-full items-center gap-3 rounded-full border border-line-strong bg-surface px-5 text-left text-base text-ink-muted transition-colors hover:border-ink-muted hover:text-ink"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
        </svg>
        Search films and series
      </button>
      <BrowseFilters onOpen={openTitle} />
      {ORDER.map((key) => (
        <PosterRail key={key} {...rails[key]} />
      ))}
    </div>
  )
}
