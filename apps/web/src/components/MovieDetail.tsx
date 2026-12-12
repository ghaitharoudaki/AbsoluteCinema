import { useState, useEffect, useId, useRef } from 'react'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import { useLogFlow } from '../lib/LogFlow'
import { useToast } from '../lib/Toast'
import type { SearchResult } from '../components/MovieSearch'
import { ensureMovieInDb, fetchMovieDetails } from '../lib/movies'
import Dialog, { CloseButton } from './Dialog'
import type { ExistingRating } from '../pages/RateMovie'
import SeriesTracker from './SeriesTracker'
import AddToList from './AddToList'
import RecommendButton from './RecommendButton'
import ReminderButton from './ReminderButton'
import ShareCardButton from './ShareCardButton'
import type { SeasonInfo } from '../lib/episodes'

interface MovieDetailProps {
  movie: SearchResult
  /** Called with the user's existing rating when they choose "Edit rating", or nothing for a new one. */
  onRate: (existing?: ExistingRating) => void
  onClose: () => void
}

interface TitleStatus {
  movieId: string | null
  rating: ExistingRating | null
  onWatchlist: boolean
}

interface CastMember {
  name: string
  character: string
  photo: string | null
}

interface Details {
  runtime_minutes: number | null
  episode_run_time: number | null
  number_of_episodes: number | null
  release_date: string | null
  overview: string | null
  genres: string[]
  vote_average: number | null
  vote_count: number | null
  budget: number | null
  revenue: number | null
  trailer_key: string | null
  cast: CastMember[]
  seasons?: SeasonInfo[]
  original_language?: string | null
  next_episode?: { season: number; episode: number; air_date: string | null; name: string | null } | null
  last_episode?: { season: number; episode: number } | null
}

const POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w400'

function formatMoney(n: number | null) {
  if (!n) return null
  return `$${(n / 1_000_000).toFixed(1)}M`
}

interface LikeThisItem {
  tmdb_id: number
  title: string
  poster_path: string | null
  release_year: string | null
  media_type: 'movie' | 'tv'
}

/** "More like this": TMDB recommendations for the title, fetched once the row scrolls near view. */
function MoreLikeThis({ movie, onOpen }: { movie: SearchResult; onOpen: (item: SearchResult) => void }) {
  const ref = useRef<HTMLElement>(null)
  const [items, setItems] = useState<LikeThisItem[] | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '300px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    fetch(`/api/tmdb/Recommendations?tmdb_id=${movie.tmdb_id}&media_type=${movie.media_type}`)
      .then((res) => (res.ok ? res.json() : { results: [] }))
      .then((data) => !cancelled && setItems(data.results ?? []))
      .catch(() => !cancelled && setItems([]))
    return () => {
      cancelled = true
    }
  }, [visible, movie.tmdb_id, movie.media_type])

  if (items && items.length === 0) return <section ref={ref} aria-hidden="true" />

  return (
    <section ref={ref} aria-labelledby="like-this-title">
      <h3 id="like-this-title" className="mb-3 text-sm font-bold">
        More like this
      </h3>
      <ul className="rail -mx-6 flex gap-3 overflow-x-auto px-6 pb-1" aria-busy={!items}>
        {items === null
          ? Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="w-24 shrink-0">
                <div className="skeleton aspect-[2/3] rounded-lg" />
                <div className="skeleton mt-1.5 h-3 w-4/5 rounded" />
              </li>
            ))
          : items.map((item) => (
              <li key={item.tmdb_id} className="w-24 shrink-0">
                <button type="button" onClick={() => onOpen(item)} className="group block w-full rounded-lg text-left" aria-label={`${item.title}${item.release_year ? ` (${item.release_year})` : ''}`}>
                  <span className="poster block aspect-[2/3] overflow-hidden rounded-lg bg-raised shadow-poster">
                    <img src={`https://image.tmdb.org/t/p/w200${item.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  </span>
                  <span className="mt-1.5 block truncate text-xs font-semibold" aria-hidden="true">{item.title}</span>
                  <span className="block text-[11px] text-ink-muted" aria-hidden="true">{item.release_year ?? ''}</span>
                </button>
              </li>
            ))}
      </ul>
    </section>
  )
}

export default function MovieDetail({ movie, onRate, onClose }: MovieDetailProps) {
  const { user } = useAuth()
  const { openTitle } = useLogFlow()
  const [details, setDetails] = useState<Details | null>(null)
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState<TitleStatus | null>(null)
  const [watchlistSaving, setWatchlistSaving] = useState(false)
  const [watchlistMessage, setWatchlistMessage] = useState<string | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreId = useId()
  const toast = useToast()

  useEffect(() => {
    fetchMovieDetails(movie.tmdb_id, movie.media_type).then((data) => {
      setDetails(data as Details | null)
      setLoading(false)
    })
  }, [movie])

  useEffect(() => {
    let cancelled = false
    setStatus(null)
    api<TitleStatus>(`titles/${movie.tmdb_id}/status?media_type=${movie.media_type}`)
      .then((data) => !cancelled && setStatus(data))
      // Without status we fall back to "not rated, not on watchlist"; the server still blocks duplicates.
      .catch(() => !cancelled && setStatus({ movieId: null, rating: null, onWatchlist: false }))
    return () => {
      cancelled = true
    }
  }, [movie])

  const myRating = status?.rating ?? null
  const onWatchlist = status?.onWatchlist ?? false

  const toggleWatchlist = async () => {
    if (!user) return
    if (!details && !onWatchlist) {
      setWatchlistMessage('Details are still loading. Try again in a moment.')
      return
    }
    setWatchlistSaving(true)
    setWatchlistMessage(null)

    try {
      if (onWatchlist && status?.movieId) {
        const movieId = status.movieId
        await api(`watchlist/${movieId}`, { method: 'DELETE' })
        setStatus((current) => current && { ...current, onWatchlist: false })
        // One tap removes it on touch, so make that tap easy to take back.
        toast('Removed from your watchlist.', {
          action: {
            label: 'Undo',
            onClick: () => {
              api('watchlist', { method: 'POST', body: { movie_id: movieId } })
                .then(() => setStatus((current) => current && { ...current, onWatchlist: true }))
                .catch(() => toast("Couldn't put it back. Try adding it again.", { tone: 'error' }))
            },
          },
        })
      } else {
        const movieId = await ensureMovieInDb(movie, details)
        await api('watchlist', { method: 'POST', body: { movie_id: movieId } })
        setStatus((current) => ({ movieId, rating: current?.rating ?? null, onWatchlist: true }))
      }
    } catch (err) {
      console.error(err)
      setWatchlistMessage(
        err instanceof ApiError && err.code === 'already_rated'
          ? "You've already logged this, so it stays off your watchlist."
          : errorMessage(err, "Your watchlist didn't update. Try again."),
      )
    } finally {
      setWatchlistSaving(false)
    }
  }

  const runtime =
    movie.media_type === 'movie'
      ? details?.runtime_minutes
        ? `${details.runtime_minutes} min`
        : null
      : details?.number_of_episodes
        ? `${details.number_of_episodes} episodes`
        : null

  const meta = [movie.release_year || 'Unknown year', movie.media_type === 'movie' ? 'Film' : 'Series', runtime]
    .filter(Boolean)
    .join(', ')

  return (
    <Dialog onClose={onClose} title={movie.title} size="lg" pinnedFooter>
      <div className="sm:max-h-[78vh] sm:overflow-y-auto">
        <div className="relative">
          {movie.poster_path && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-cover bg-center opacity-30 blur-2xl"
              style={{ backgroundImage: `url(${POSTER_BASE_URL}${movie.poster_path})` }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent to-surface" aria-hidden="true" />

          <div className="relative flex gap-5 p-6">
            {movie.poster_path ? (
              <img
                src={`${POSTER_BASE_URL}${movie.poster_path}`}
                alt=""
                className="h-44 w-[7.3rem] shrink-0 rounded-xl object-cover shadow-poster sm:h-52 sm:w-[8.7rem]"
              />
            ) : (
              <div className="flex h-44 w-[7.3rem] shrink-0 items-center justify-center rounded-xl bg-raised text-xs text-ink-muted">
                No poster
              </div>
            )}

            <div className="min-w-0 flex-1 pt-1">
              <div className="flex items-start gap-2">
                <p className="flex-1 font-display text-4xl font-extrabold leading-[0.95] sm:text-5xl">{movie.title}</p>
                <CloseButton onClick={onClose} />
              </div>
              <p className="mt-3 text-sm text-ink-muted">{meta}</p>

              {!loading && details?.vote_average != null && details.vote_average > 0 && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                  <span className="ticket ticket-soft text-lg">{details.vote_average.toFixed(1)}</span>
                  TMDB average, {details.vote_count?.toLocaleString()} votes
                </p>
              )}

              {!loading && details && (details.genres?.length ?? 0) > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Genres">
                  {details.genres.map((g) => (
                    <li key={g} className="rounded-full bg-raised px-2.5 py-0.5 text-xs font-medium text-ink-muted">
                      {g}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-7 px-6 pb-6">
          {myRating && (
            <p className="flex items-center gap-3 rounded-xl bg-brand/10 px-4 py-3 text-sm font-medium text-brand">
              <span className="ticket text-base">{Number(myRating.rating).toFixed(1)}</span>
              You've logged this. Choose Edit rating to change or remove it.
            </p>
          )}

          {loading ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading details">
              <div className="skeleton h-3.5 w-full rounded" />
              <div className="skeleton h-3.5 w-11/12 rounded" />
              <div className="skeleton h-3.5 w-3/4 rounded" />
            </div>
          ) : (
            <>
              {details?.overview && <p className="max-w-prose leading-relaxed text-ink-muted">{details.overview}</p>}

              {movie.media_type === 'tv' && user && status && details?.seasons && details.seasons.length > 0 && (
                <SeriesTracker
                  series={movie}
                  seasons={details.seasons}
                  movieId={status.movieId}
                  details={details}
                  nextEpisode={details.next_episode ?? null}
                  lastAired={details.last_episode ?? null}
                  isAnime={details.original_language === 'ja' && (details.genres ?? []).includes('Animation')}
                />
              )}

              {details && (details.cast?.length ?? 0) > 0 && (
                <section>
                  <h3 className="mb-3 text-sm font-bold">Cast</h3>
                  <ul className="rail -mx-6 flex gap-4 overflow-x-auto px-6 pb-1">
                    {details.cast.map((c) => (
                      <li key={c.name} className="w-[4.5rem] shrink-0 text-center">
                        {c.photo ? (
                          <img src={c.photo} alt="" className="mx-auto h-16 w-16 rounded-full object-cover" />
                        ) : (
                          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-raised text-lg font-bold text-ink-muted">
                            {c.name.charAt(0)}
                          </div>
                        )}
                        <p className="mt-1.5 truncate text-xs font-semibold">{c.name}</p>
                        <p className="truncate text-[11px] text-ink-muted">{c.character}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {details?.trailer_key && (
                <div className="aspect-video w-full overflow-hidden rounded-xl bg-raised">
                  <iframe
                    src={`https://www.youtube.com/embed/${details.trailer_key}`}
                    title={`${movie.title} trailer`}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full"
                  />
                </div>
              )}

              {movie.media_type === 'movie' && (details?.budget || details?.revenue) && (
                <dl className="grid grid-cols-2 gap-3">
                  {details.budget ? (
                    <div className="rounded-xl bg-raised p-4">
                      <dt className="text-xs text-ink-muted">Budget</dt>
                      <dd className="mt-1 font-display text-2xl font-extrabold tabular">{formatMoney(details.budget)}</dd>
                    </div>
                  ) : null}
                  {details.revenue ? (
                    <div className="rounded-xl bg-raised p-4">
                      <dt className="text-xs text-ink-muted">Box office</dt>
                      <dd className="mt-1 font-display text-2xl font-extrabold tabular">{formatMoney(details.revenue)}</dd>
                    </div>
                  ) : null}
                </dl>
              )}

              <MoreLikeThis
                movie={movie}
                onOpen={(item) => {
                  onClose()
                  openTitle(item)
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Pinned on phones so Rate it never sits under the cast and trailer */}
      <div className="sticky bottom-0 z-10 border-t border-line bg-surface/95 px-6 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 backdrop-blur sm:pb-4">
        {/* Always in the DOM so screen readers announce new messages */}
        <p role="status" className={watchlistMessage ? 'mb-3 text-sm text-ink-muted' : 'sr-only'}>
          {watchlistMessage}
        </p>
        {moreOpen && user && status && (
          <div id={moreId} className="mb-3 flex flex-wrap items-center gap-2">
            <AddToList movieId={status.movieId} title={movie.title} ensureMovieId={() => ensureMovieInDb(movie, details)} />
            <RecommendButton movieId={status.movieId} title={movie.title} ensureMovieId={() => ensureMovieInDb(movie, details)} />
            {details?.release_date && details.release_date > new Date().toISOString().slice(0, 10) && (
              <ReminderButton movieId={status.movieId} title={movie.title} releaseDate={details.release_date} ensureMovieId={() => ensureMovieInDb(movie, details)} />
            )}
            {status.rating && (
              <ShareCardButton
                kind="rating"
                data={{ title: movie.title, year: movie.release_year, posterPath: movie.poster_path, rating: Number(status.rating.rating), review: status.rating.description, mediaType: movie.media_type }}
              />
            )}
          </div>
        )}
        <div className="flex items-center gap-2">
          {!myRating && (
            <button
              type="button"
              onClick={() => void toggleWatchlist()}
              disabled={watchlistSaving || !status}
              aria-pressed={onWatchlist}
              aria-label={onWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
              title={onWatchlist ? 'On your watchlist' : 'Add to watchlist'}
              className={`flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors disabled:cursor-wait disabled:opacity-60 ${
                onWatchlist ? 'border-brand/40 bg-brand/10 text-brand' : 'border-line-strong text-ink hover:bg-raised'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill={onWatchlist ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinejoin="round" d="M6 3.5h12v17l-6-4-6 4z" />
              </svg>
            </button>
          )}
          {user && status && (
            <button
              type="button"
              onClick={() => setMoreOpen((open) => !open)}
              aria-expanded={moreOpen}
              aria-controls={moreId}
              aria-label="More actions: add to list, recommend, remind, share"
              title="More"
              className={`flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors ${
                moreOpen ? 'border-ink-muted bg-raised text-ink' : 'border-line-strong text-ink hover:bg-raised'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={() => onRate(myRating ?? undefined)}
            disabled={!status}
            aria-busy={!status}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-brand px-6 text-base font-bold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-wait disabled:opacity-60 sm:ml-auto sm:flex-none"
          >
            {!status && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />
            )}
            {myRating ? 'Edit rating' : 'Rate it'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
