import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { useMe } from '../lib/MeContext'
import { useLogFlow } from '../lib/LogFlow'
import { useToast } from '../lib/Toast'
import { usePageTitle } from '../lib/usePageTitle'
import { api, errorMessage } from '../lib/api'
import { timeAgo } from '../lib/library'
import ContinueWatching from '../components/ContinueWatching'
import Avatar from '../components/Avatar'
import LockIcon from '../components/LockIcon'
import { toSearchResult, type PosterItem } from '../components/PosterRail'
import RecommendButton from '../components/RecommendButton'

interface Movie extends PosterItem {
  id: string
}

interface Rating {
  id: string
  movie_id: string
  user_id: string
  rating: number
  description: string | null
  created_at: string
  is_private?: boolean
  movie: Movie
  profile: { username: string; avatar_url: string | null }
  /** Your own score for this title, when you've rated it too. */
  my_rating?: number | null
}

interface FeaturedMovie extends Movie {
  avg_score: number
  rating_count: number
}

interface ReactionRow {
  rating_id: string
  user_id: string
  reaction: 'like' | 'dislike'
}

interface Comment {
  id: string
  rating_id: string
  user_id: string
  content: string
  profile: { username: string } | null
}

interface SocialData {
  reactions: ReactionRow[]
  comments: Comment[]
}

interface HomeData extends SocialData {
  featured: FeaturedMovie | null
  recentRatings: Rating[]
}

interface ReactionSummary {
  likes: number
  dislikes: number
  mine: 'like' | 'dislike' | null
}

function greeting(hour: number) {
  if (hour < 5) return 'Late show'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function Home() {
  usePageTitle('Home')
  const { user } = useAuth()
  const { me, stats, refresh: refreshMe } = useMe()
  const { openSearch, openTitle, version } = useLogFlow()
  const toast = useToast()

  const [featured, setFeatured] = useState<FeaturedMovie | null>(null)
  const [ratings, setRatings] = useState<Rating[]>([])
  const [theaters, setTheaters] = useState<PosterItem[]>([])
  const [reactions, setReactions] = useState<Record<string, ReactionSummary>>({})
  const [comments, setComments] = useState<Record<string, Comment[]>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const firstName = me?.display_name?.split(' ')[0] || user?.name?.split(' ')[0] || me?.username || 'there'

  const applySocial = useCallback(
    ({ reactions: rows, comments: commentRows }: SocialData, ratingIds?: string[], merge = false) => {
      const summary: Record<string, ReactionSummary> = {}
      rows.forEach((row) => {
        const current = (summary[row.rating_id] ||= { likes: 0, dislikes: 0, mine: null })
        if (row.reaction === 'like') current.likes += 1
        else current.dislikes += 1
        if (row.user_id === user?.id) current.mine = row.reaction
      })
      const grouped: Record<string, Comment[]> = {}
      commentRows.forEach((comment) => (grouped[comment.rating_id] ||= []).push(comment))
      if (merge) {
        // Replace only the given ratings' entries (empty ones included), keep the rest.
        const ids = ratingIds ?? []
        setReactions((all) => {
          const next = { ...all }
          ids.forEach((id) => delete next[id])
          return { ...next, ...summary }
        })
        setComments((all) => {
          const next = { ...all }
          ids.forEach((id) => delete next[id])
          return { ...next, ...grouped }
        })
      } else {
        setReactions(summary)
        setComments(grouped)
      }
    },
    [user?.id],
  )

  const [scope, setScope] = useState<'all' | 'following'>('all')
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [home, page] = await Promise.all([
        api<HomeData>('home'),
        api<SocialData & { ratings: Rating[]; hasMore: boolean }>(`feed?scope=${scope}`),
      ])
      setFeatured(home.featured)
      setRatings(page.ratings)
      setHasMore(page.hasMore)
      applySocial(page)
    } catch (error) {
      setLoadError(errorMessage(error, 'Your feed didn’t load. Check your connection and try again.'))
    } finally {
      setLoading(false)
    }
  }, [applySocial, scope])

  useEffect(() => {
    void load()
  }, [load, version])

  // Keep the "Get set up" checks current after logging or following someone elsewhere.
  useEffect(() => {
    refreshMe()
  }, [refreshMe, version])

  const loadMore = async () => {
    const last = ratings[ratings.length - 1]
    if (!last) return
    setLoadingMore(true)
    try {
      const page = await api<SocialData & { ratings: Rating[]; hasMore: boolean }>(`feed?scope=${scope}&before=${encodeURIComponent(last.created_at)}`)
      setRatings((all) => [...all, ...page.ratings.filter((r) => !all.some((x) => x.id === r.id))])
      setHasMore(page.hasMore)
      applySocial(page, page.ratings.map((r) => r.id), true)
    } catch (error) {
      toast(errorMessage(error, 'Older ratings didn’t load. Try again.'), { tone: 'error' })
    } finally {
      setLoadingMore(false)
    }
  }

  const saveToWatchlist = async (rating: Rating) => {
    try {
      await api('watchlist', { method: 'POST', body: { movie_id: rating.movie.id } })
      toast(`${rating.movie.title} saved to your watchlist`)
    } catch (error) {
      toast(errorMessage(error, 'That didn’t save. Try again.'), { tone: 'error' })
    }
  }

  useEffect(() => {
    fetch('/api/tmdb/boxoffice')
      .then((res) => (res.ok ? res.json() : { results: [] }))
      .then((data) => setTheaters((data.results || []).slice(0, 4)))
      .catch(() => setTheaters([]))
  }, [])

  // Load the next page when the end of the feed scrolls into view.
  const sentinelRef = useRef<HTMLDivElement>(null)
  const loadMoreRef = useRef(loadMore)
  loadMoreRef.current = loadMore
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || loadingMore) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMoreRef.current()
    }, { rootMargin: '400px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMore, loading, loadingMore, ratings.length])

  const reloadSocial = async (ratingId: string) => {
    applySocial(await api<SocialData>(`social?rating_ids=${ratingId}`), [ratingId], true)
  }

  const toggleReaction = async (ratingId: string, kind: 'like' | 'dislike') => {
    const previous = reactions[ratingId] ?? { likes: 0, dislikes: 0, mine: null }
    const next: ReactionSummary = { ...previous, mine: previous.mine === kind ? null : kind }
    if (previous.mine === 'like') next.likes -= 1
    if (previous.mine === 'dislike') next.dislikes -= 1
    if (next.mine === 'like') next.likes += 1
    if (next.mine === 'dislike') next.dislikes += 1
    // Optimistic: the count moves at once, and rolls back if the save fails.
    setReactions((all) => ({ ...all, [ratingId]: next }))
    try {
      await api('reactions', { method: 'PUT', body: { rating_id: ratingId, reaction: next.mine } })
    } catch (error) {
      setReactions((all) => ({ ...all, [ratingId]: previous }))
      toast(errorMessage(error, 'Your reaction didn’t save. Try again.'), { tone: 'error' })
    }
  }

  const addComment = async (ratingId: string, content: string) => {
    await api('comments', { method: 'POST', body: { rating_id: ratingId, content } })
    await reloadSocial(ratingId)
  }

  // Optimistic with Undo: the reply disappears at once and is only deleted on the server
  // once the toast goes away, so a mis-tap next to someone's name is easy to take back.
  const deleteComment = (comment: Comment) => {
    const index = (comments[comment.rating_id] || []).findIndex((c) => c.id === comment.id)
    const restore = () =>
      setComments((all) => {
        const list = all[comment.rating_id] || []
        if (list.some((c) => c.id === comment.id)) return all
        const next = [...list]
        next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, comment)
        return { ...all, [comment.rating_id]: next }
      })
    setComments((all) => ({ ...all, [comment.rating_id]: (all[comment.rating_id] || []).filter((c) => c.id !== comment.id) }))
    toast('Reply deleted', {
      action: { label: 'Undo', onClick: restore },
      onExpire: () => {
        api(`comments/${comment.id}`, { method: 'DELETE' }).catch((error) => {
          restore()
          toast(errorMessage(error, 'That reply couldn’t be deleted. Try again.'), { tone: 'error' })
        })
      },
    })
  }

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000
  const thisWeek = ratings.filter((r) => Date.parse(r.created_at) > weekAgo).length

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 md:space-y-14 md:py-10">
      <section className="hero-in flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-6">
        <div>
          {/* Phones: one line, so the feed starts higher. Larger screens keep the marquee name. */}
          <h1 className="font-display font-black uppercase">
            <span className="block text-4xl leading-none md:hidden">
              {greeting(new Date().getHours())}, {firstName}
            </span>
            <span className="hidden md:block">
              <span className="block font-body text-sm font-semibold normal-case text-brand">{greeting(new Date().getHours())}</span>
              <span className="mt-1 block text-[clamp(3rem,8vw,5.5rem)] leading-[0.85]">{firstName}</span>
            </span>
          </h1>
          <p className="mt-2 max-w-lg text-ink-muted md:mt-3">
            {loading
              ? 'Catching up on what your friends watched…'
              : thisWeek > 0
                ? `${thisWeek} new ${thisWeek === 1 ? 'rating' : 'ratings'} from the group this week.`
                : 'Quiet week in the group. Log something and get the conversation going.'}
          </p>
        </div>
        {/* Phones: one swipeable row of the extras that aren't in the tab bar */}
        <nav aria-label="Shortcuts" className="rail -mx-4 flex gap-2 overflow-x-auto px-4 md:hidden">
          {([
            ['/quick-rate', 'Quick rate', 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z'],
            ['/movie-night', 'Movie night', 'M4 6h16v10H4zM8 20h8M12 16v4'],
            ['/wrapped', 'Wrapped', 'M4 19V9m6 10V5m6 14v-7m4 7H2'],
          ] as const).map(([to, label, d]) => (
            <Link key={to} to={to} className="flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold transition-colors hover:border-ink-muted">
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-brand" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d={d} />
              </svg>
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Shortcuts" className="hidden flex-wrap justify-end gap-2 md:flex">
          {([
            ['/discover', 'Find something', 'M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5z'],
            ['/quick-rate', 'Quick rate', 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z'],
            ['/movie-night', 'Movie night', 'M4 6h16v10H4zM8 20h8M12 16v4'],
            ['/messages', 'Messages', 'M4 5h16v11H9l-5 4z'],
          ] as const).map(([to, label, d]) => (
            <Link key={to} to={to} className="flex min-h-11 items-center gap-2.5 rounded-full border border-line bg-surface px-4 text-sm font-semibold transition-colors hover:border-ink-muted">
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-brand" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d={d} />
              </svg>
              {label}
            </Link>
          ))}
        </nav>
      </section>

      {me && stats && <GetSetUp userId={me.id} stats={stats} onLog={openSearch} />}

      <NewEpisodes onOpen={openTitle} />

      <ContinueWatching refreshKey={version} onOpen={openTitle} />

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {loadError}
          <button type="button" onClick={() => void load()} className="min-h-11 rounded-full border border-danger/40 px-4 font-semibold hover:bg-danger/10">
            Try again
          </button>
        </div>
      )}

      {/* minmax(0, …) stops long titles/reviews from widening the column past the screen */}
      <section className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-extrabold">From the group</h2>
              <p className="mt-1 text-sm text-ink-muted">The latest ratings. React, or reply to start a thread.</p>
            </div>
            <div role="radiogroup" aria-label="Show ratings from" className="inline-flex gap-1 rounded-full bg-raised p-1">
              {([
                ['all', 'All'],
                ['following', 'Following'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope === value}
                  onClick={() => {
                    setLoading(true)
                    setScope(value)
                  }}
                  className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${scope === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ol className="mt-5 space-y-3" aria-busy={loading}>
            {loading
              ? Array.from({ length: 3 }, (_, i) => <li key={i} className="skeleton h-44 rounded-2xl" />)
              : ratings.length > 0
                ? ratings.map((rating, i) => {
                    const label = feedDay(rating.created_at)
                    const showLabel = i === 0 || feedDay(ratings[i - 1].created_at) !== label
                    return (
                      <Fragment key={rating.id}>
                        {showLabel && (
                          <li className={`flex items-center gap-3 ${i === 0 ? '' : 'pt-4'}`}>
                            <h3 className="text-sm font-semibold text-ink-muted">{label}</h3>
                            <span className="h-px flex-1 bg-line" aria-hidden="true" />
                          </li>
                        )}
                        <FeedCard
                          rating={rating}
                          reactions={reactions[rating.id]}
                          comments={comments[rating.id] ?? []}
                          myId={user?.id}
                          onOpen={() => openTitle(toSearchResult(rating.movie))}
                          onReact={(kind) => void toggleReaction(rating.id, kind)}
                          onComment={(content) => addComment(rating.id, content)}
                          onDeleteComment={deleteComment}
                          onSave={rating.user_id !== user?.id && rating.my_rating == null ? () => void saveToWatchlist(rating) : undefined}
                        />
                      </Fragment>
                    )
                  })
                : (
                    <li className="rounded-2xl border border-dashed border-line px-6 py-10 text-center">
                      <p className="font-display text-2xl font-extrabold">{scope === 'following' ? 'Nothing from people you follow' : 'Nothing shared with you yet'}</p>
                      <p className="mt-1 text-sm text-ink-muted">{scope === 'following' ? 'Follow friends on the People page and their ratings land here.' : 'Ratings show here from people who follow you. Log yours and the people you follow see it.'}</p>
                      {scope === 'following' ? (
                        <Link to="/people" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-sm font-bold text-on-brand hover:bg-brand-hover">
                          Find people to follow
                        </Link>
                      ) : (
                        <button type="button" onClick={openSearch} className="mt-4 min-h-11 rounded-full bg-brand px-5 text-sm font-bold text-on-brand hover:bg-brand-hover">
                          Log a film
                        </button>
                      )}
                    </li>
                  )}
          </ol>
          {!loading && hasMore && (
            <div ref={sentinelRef}>
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="mt-4 min-h-11 w-full rounded-full border border-line text-sm font-semibold text-ink-muted transition-colors hover:border-ink-muted hover:text-ink disabled:cursor-wait disabled:opacity-60"
              >
                {loadingMore ? 'Loading older ratings…' : 'Show older ratings'}
              </button>
            </div>
          )}
          {!loading && !hasMore && ratings.length > 5 && <p className="mt-6 text-center text-xs text-ink-muted">You’re all caught up.</p>}
        </div>

        <aside className="min-w-0 space-y-10 lg:sticky lg:top-24 lg:self-start">
          <section aria-labelledby="favorite-title">
            <h2 id="favorite-title" className="font-display text-3xl font-extrabold">Group favorite</h2>
            <p className="mt-1 text-sm text-ink-muted">The best-rated title among the logs shared with you.</p>
            {featured ? (
              <button
                type="button"
                onClick={() => openTitle(toSearchResult(featured))}
                className="group mt-5 block w-full overflow-hidden rounded-2xl border border-line bg-surface text-left"
              >
                <span className="relative block aspect-[16/10] overflow-hidden bg-raised">
                  {featured.poster_path && (
                    <img
                      src={`https://image.tmdb.org/t/p/w500${featured.poster_path}`}
                      alt=""
                      className="h-full w-full object-cover object-[center_20%] transition-transform duration-500 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-transparent" aria-hidden="true" />
                </span>
                <span className="relative -mt-16 flex items-end justify-between gap-4 px-5 pb-5">
                  <span className="min-w-0">
                    <span className="block font-display text-3xl font-extrabold leading-none">{featured.title}</span>
                    <span className="mt-2 block text-sm text-ink-muted">
                      {featured.release_year ?? 'Year unknown'}, {featured.rating_count} {featured.rating_count === 1 ? 'rating' : 'ratings'}
                    </span>
                  </span>
                  <span className="ticket shrink-0 text-3xl">{featured.avg_score?.toFixed(1) ?? '–'}</span>
                </span>
              </button>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-line px-6 py-8 text-sm text-ink-muted">
                {loading ? 'Loading…' : 'Once a few titles are rated, the group’s top pick shows up here.'}
              </div>
            )}
          </section>

          {theaters.length > 0 && (
            <section aria-labelledby="theaters-teaser">
              <div className="flex items-end justify-between gap-3">
                <h2 id="theaters-teaser" className="font-display text-3xl font-extrabold">In theaters</h2>
                <Link to="/discover?see=theaters" className="text-sm font-semibold text-brand underline-offset-4 hover:underline">
                  See all<span className="sr-only"> titles in theaters</span>
                </Link>
              </div>
              <ul className="mt-4 grid grid-cols-4 gap-3">
                {theaters.map((item) => (
                  <li key={item.tmdb_id}>
                    <button type="button" onClick={() => openTitle(toSearchResult(item))} className="block w-full rounded-lg" aria-label={item.title}>
                      <span className="poster block aspect-[2/3] overflow-hidden rounded-lg bg-raised shadow-poster">
                        {item.poster_path && <img src={`https://image.tmdb.org/t/p/w200${item.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </section>
    </div>
  )
}

interface FeedCardProps {
  rating: Rating
  reactions?: ReactionSummary
  comments: Comment[]
  myId?: string
  onOpen: () => void
  onReact: (kind: 'like' | 'dislike') => void
  onComment: (content: string) => Promise<void>
  onDeleteComment: (comment: Comment) => void
  /** Shown for titles you haven't rated: save it to your watchlist in one tap. */
  onSave?: () => void
}

/** "Today", "Yesterday", a weekday within the week, then the date. */
function feedDay(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 864e5)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' })
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

/** How your score compares with theirs, in words. */
function compare(theirs: number, mine: number) {
  const diff = Math.round((mine - theirs) * 10) / 10
  if (Math.abs(diff) <= 0.5) return 'You agree'
  return diff > 0 ? `You liked it more (+${diff.toFixed(1)})` : `You liked it less (${diff.toFixed(1)})`
}

function FeedCard({ rating, reactions, comments, myId, onOpen, onReact, onComment, onDeleteComment, onSave }: FeedCardProps) {
  const [replying, setReplying] = useState(false)
  const [draft, setDraft] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [saved, setSaved] = useState(false)
  const username = rating.profile?.username || 'A friend'
  const isMine = rating.user_id === myId
  const visibleComments = showAll ? comments : comments.slice(-2)
  const score = Number(rating.rating)
  const longReview = (rating.description?.length ?? 0) > 180

  const submit = async () => {
    const content = draft.trim()
    if (!content) return
    setPosting(true)
    setError(null)
    try {
      await onComment(content)
      setDraft('')
    } catch (err) {
      setError(errorMessage(err, 'Your reply didn’t post. Try again.'))
    } finally {
      setPosting(false)
    }
  }

  const action = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors'

  const reactionButton = (kind: 'like' | 'dislike') => {
    const active = reactions?.mine === kind
    const count = kind === 'like' ? reactions?.likes ?? 0 : reactions?.dislikes ?? 0
    return (
      <button
        type="button"
        onClick={() => onReact(kind)}
        aria-pressed={active}
        aria-label={`${kind === 'like' ? 'Like' : 'Dislike'} (${count})`}
        className={`${action} ${active ? 'bg-brand/15 text-brand' : 'text-ink-muted hover:bg-raised hover:text-ink'}`}
      >
        <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${kind === 'dislike' ? 'rotate-180' : ''} ${active ? 'scale-110' : ''}`} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinejoin="round" d="M7 11v9H4v-9h3zm0 0l4-8a2 2 0 012 2v4h5.5a2 2 0 012 2.3l-1.2 7A2 2 0 0117.3 20H7" />
        </svg>
        {count > 0 ? <span className="tabular">{count}</span> : kind === 'like' && <span aria-hidden="true">Like</span>}
      </button>
    )
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-ink-muted/40">
      <div className="flex gap-4 p-4">
        <button type="button" onClick={onOpen} aria-label={`Open ${rating.movie.title}`} className="poster h-32 w-[5.5rem] shrink-0 overflow-hidden rounded-xl bg-raised shadow-poster sm:h-36 sm:w-24">
          {rating.movie.poster_path ? (
            <img src={`https://image.tmdb.org/t/p/w342${rating.movie.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full items-center justify-center p-2 text-center text-xs text-ink-muted">{rating.movie.title}</span>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm">
            <Link to={`/profile/${username}`} className="flex min-w-0 items-center gap-2 rounded-full">
              <Avatar url={rating.profile?.avatar_url} name={username} className="h-6 w-6 text-[10px]" />
              <span className="truncate font-semibold hover:underline">{isMine ? 'You' : username}</span>
            </Link>
            {rating.is_private && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-[11px] font-semibold text-ink-muted" title="Private log: only you can see it">
                <LockIcon className="h-3 w-3" />
                Only you
              </span>
            )}
            <time dateTime={rating.created_at} title={new Date(rating.created_at).toLocaleString()} className="ml-auto shrink-0 text-xs text-ink-muted">
              {timeAgo(rating.created_at)}
            </time>
          </div>

          <div className="mt-2 flex items-start gap-3">
            <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
              <span className="line-clamp-2 block font-display text-2xl font-extrabold leading-[1.05] transition-colors hover:text-brand">{rating.movie.title}</span>
              <span className="mt-1 block text-xs text-ink-muted">{rating.movie.release_year ?? 'Year unknown'}{rating.movie.media_type === 'tv' ? ', series' : ', film'}</span>
            </button>
            <span className="ticket shrink-0 text-2xl" aria-label={`Rated ${score.toFixed(1)} out of 10`}>{score.toFixed(1)}</span>
          </div>

          {rating.my_rating != null && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-[11px] font-semibold text-ink-muted">
              <span className="tabular text-ink">You: {Number(rating.my_rating).toFixed(1)}</span>
              <span aria-hidden="true">·</span>
              {compare(score, Number(rating.my_rating))}
            </p>
          )}

          {rating.description && (
            <blockquote className="mt-2.5 border-l-2 border-brand/50 pl-3 text-sm leading-relaxed text-ink/90">
              <p className={expanded ? 'whitespace-pre-wrap' : 'line-clamp-3'}>{rating.description}</p>
              {longReview && (
                <button type="button" onClick={() => setExpanded((v) => !v)} className="-my-1 min-h-11 text-sm font-semibold text-ink-muted hover:text-ink">
                  {expanded ? 'Show less' : 'Read more'}
                </button>
              )}
            </blockquote>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 border-t border-line px-1">
        {reactionButton('like')}
        {reactionButton('dislike')}
        <button
          type="button"
          onClick={() => setReplying((value) => !value)}
          aria-expanded={replying}
          className={`${action} ${replying ? 'bg-raised text-ink' : 'text-ink-muted hover:bg-raised hover:text-ink'}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinejoin="round" d="M4 5h16v11H9l-5 4z" />
          </svg>
          {comments.length > 0 ? comments.length : 'Reply'}
          {comments.length > 0 && <span className="sr-only"> {comments.length === 1 ? 'reply' : 'replies'}</span>}
        </button>
        <span className="ml-auto flex items-center gap-1">
          {onSave && (
            <button
              type="button"
              onClick={() => {
                onSave()
                setSaved(true)
              }}
              disabled={saved}
              aria-label={saved ? 'Saved to your watchlist' : `Save ${rating.movie.title} to your watchlist`}
              className={`${action} ${saved ? 'text-brand' : 'text-ink-muted hover:bg-raised hover:text-ink'}`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinejoin="round" d="M6 3h12v18l-6-4-6 4z" />
              </svg>
              {saved ? 'Saved' : 'Save'}
            </button>
          )}
          <RecommendButton compact movieId={rating.movie.id} title={rating.movie.title} ensureMovieId={() => Promise.resolve(rating.movie.id)} />
        </span>
      </div>

      {(comments.length > 0 || replying) && (
        <div className="space-y-2 border-t border-line bg-raised/40 px-4 py-3">
          {comments.length > 2 && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="min-h-11 text-sm font-semibold text-ink-muted hover:text-ink">
              Show {comments.length - 2} earlier {comments.length - 2 === 1 ? 'reply' : 'replies'}
            </button>
          )}
          {comments.length > 0 && (
            <ul className="space-y-2">
              {visibleComments.map((comment) => {
                const who = comment.profile?.username || 'A friend'
                return (
                  <li key={comment.id} className="group flex items-start gap-2.5 text-sm">
                    <Avatar url={null} name={who} className="mt-0.5 h-6 w-6 shrink-0 text-[10px]" />
                    <p className="min-w-0 flex-1 break-words">
                      <Link to={`/profile/${who}`} className="font-semibold hover:underline">{who}</Link> <span className="text-ink/85">{comment.content}</span>
                    </p>
                    {(comment.user_id === myId || isMine) && (
                      <button type="button" onClick={() => onDeleteComment(comment)} className="-my-2.5 min-h-11 shrink-0 rounded-full px-3 text-sm font-medium text-ink-muted opacity-100 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100">
                        Delete
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <label htmlFor={`reply-${rating.id}`} className="sr-only">
              Reply to {username} about {rating.movie.title}
            </label>
            <input
              id={`reply-${rating.id}`}
              autoFocus={replying && comments.length === 0}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={isMine ? 'Add to the conversation' : `Reply to ${username}`}
              maxLength={500}
              className="min-h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-surface px-4 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={posting || !draft.trim()}
              className="min-h-11 rounded-full px-4 text-sm font-semibold text-brand transition-colors hover:bg-brand/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {posting ? 'Posting…' : 'Post'}
            </button>
          </form>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      )}
    </li>
  )
}

interface NewEpisode {
  movie: PosterItem
  season: number
  episode: number
  name: string | null
  air_date: string
}

/** "New episodes": series you follow with an episode out in the last three weeks that you haven't ticked. */
function NewEpisodes({ onOpen }: { onOpen: (item: ReturnType<typeof toSearchResult>) => void }) {
  const [items, setItems] = useState<NewEpisode[]>([])
  useEffect(() => {
    api<{ items: NewEpisode[] }>('new-episodes')
      .then(({ items: rows }) => setItems(rows))
      .catch(() => setItems([]))
  }, [])
  if (items.length === 0) return null
  return (
    <section aria-labelledby="new-episodes">
      <h2 id="new-episodes" className="font-display text-3xl font-extrabold">New episodes</h2>
      <p className="mt-1 text-sm text-ink-muted">Out recently for series you’re watching.</p>
      <ul className="rail -mx-4 mt-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
        {items.map((item) => (
          <li key={item.movie.tmdb_id} className="shrink-0">
            <button type="button" onClick={() => onOpen(toSearchResult(item.movie))} className="flex w-72 items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left hover:border-ink-muted">
              <span className="h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-raised">
                {item.movie.poster_path && <img src={`https://image.tmdb.org/t/p/w200${item.movie.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{item.movie.title}</span>
                <span className="block text-sm font-semibold text-brand">S{item.season}E{item.episode} is out</span>
                <span className="block truncate text-xs text-ink-muted">{item.name ?? ''}{item.name ? ', ' : ''}{new Date(item.air_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * First-run checklist: shown until you've logged something and followed someone,
 * or closed it. The two things that make the app useful on day one.
 */
function GetSetUp({ userId, stats, onLog }: { userId: string; stats: { ratings: number; following: number }; onLog: () => void }) {
  const key = `ac:setup-dismissed:${userId}`
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  const logged = stats.ratings > 0
  const following = stats.following > 0
  if (dismissed || (logged && following)) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(key, '1')
    } catch {
      /* private mode: hide for this visit only */
    }
  }

  const steps = [
    { done: logged, label: 'Import from Letterboxd or Simkl', hint: 'Bring your history over in one go', to: '/import' },
    { done: following, label: 'Follow your friends', hint: 'Their ratings fill your feed', to: '/people' },
    { done: logged, label: 'Log your first film', hint: 'Search, rate, done', onClick: onLog },
  ]
  const row = 'flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left transition-colors hover:bg-raised'

  return (
    <section aria-labelledby="get-set-up" className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="get-set-up" className="font-display text-2xl font-extrabold">Get set up</h2>
          <p className="text-sm text-ink-muted">{steps.filter((step) => step.done).length} of 3 done</p>
        </div>
        <button type="button" onClick={dismiss} className="min-h-11 rounded-full px-3 text-sm font-semibold text-ink-muted hover:bg-raised hover:text-ink">
          Hide
        </button>
      </div>
      <ul className="mt-2 space-y-1">
        {steps.map((step) => {
          const body = (
            <>
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${step.done ? 'border-success bg-success text-canvas' : 'border-line-strong'}`}
                aria-hidden="true"
              >
                {step.done && (
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${step.done ? 'text-ink-muted line-through' : ''}`}>{step.label}</span>
                <span className="block text-xs text-ink-muted">{step.done ? 'Done' : step.hint}</span>
              </span>
            </>
          )
          return (
            <li key={step.label}>
              {step.to ? (
                <Link to={step.to} className={row}>{body}</Link>
              ) : (
                <button type="button" onClick={step.onClick} className={row}>{body}</button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
