import { useState, useEffect } from 'react'
import { api, ApiError, errorMessage } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import type { SearchResult } from '../components/MovieSearch'
import StarRating from '../components/StarRating'
import Dialog, { CloseButton } from '../components/Dialog'
import { ensureMovieInDb, fetchMovieDetails } from '../lib/movies'
import LockIcon from '../components/LockIcon'

type DateMode = 'exact' | 'release' | 'unknown'

export interface ExistingRating {
  id: string
  rating: number
  description: string | null
  watched_date: string | null
  date_type: DateMode
  is_private?: boolean
  series_status?: SeriesStatus | null
}

type SeriesStatus = 'completed' | 'watching' | 'dropped'

interface RateMovieProps {
  movie: SearchResult
  onDone: () => void
  onCancel: () => void
  existingRating?: ExistingRating
}

interface Details {
  runtime_minutes: number | null
  episode_run_time: number | null
  number_of_episodes: number | null
  release_date: string | null
  genres?: string[]
  seasons?: { season_number: number; episode_count: number }[]
}

const POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w300'

export default function RateMovie({ movie, onDone, onCancel, existingRating }: RateMovieProps) {
  const { user } = useAuth()
  const [details, setDetails] = useState<Details | null>(null)
  const [rating, setRating] = useState<number | null>(existingRating?.rating ?? null)
  const [description, setDescription] = useState(existingRating?.description ?? '')
  const [dateMode, setDateMode] = useState<DateMode>(existingRating?.date_type ?? 'unknown')
  const [exactDate, setExactDate] = useState(existingRating?.watched_date ?? '')
  const [isPrivate, setIsPrivate] = useState(existingRating?.is_private ?? false)
  const isSeries = movie.media_type === 'tv'
  const seasonCount = (details?.seasons ?? []).filter((s) => s.season_number > 0).length
  // Rating a series usually means you finished it, so that's the default.
  const [seriesStatus, setSeriesStatus] = useState<SeriesStatus>(existingRating?.series_status ?? 'completed')
  const [throughSeason, setThroughSeason] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    fetchMovieDetails(movie.tmdb_id, movie.media_type).then(setDetails)
  }, [movie])

  // Still watching a series: rating is optional; without one we only save how far they are.
  const ratingOptional = isSeries && seriesStatus === 'watching' && !existingRating

  const handleSubmit = async () => {
    if (rating === null && ratingOptional) {
      setSubmitting(true)
      setError(null)
      try {
        const movieId = await ensureMovieInDb(movie, details)
        await api('series-progress', { method: 'PUT', body: { movie_id: movieId, through_season: throughSeason ? Number(throughSeason) : null } })
        onDone()
      } catch (err) {
        setError(errorMessage(err, "That didn't save. Check your connection and try again."))
      } finally {
        setSubmitting(false)
      }
      return
    }
    if (rating === null) {
      setError('Add a rating first. A rough guess is fine.')
      return
    }
    if (dateMode === 'exact' && !exactDate) {
      setError("Pick the date you watched it, or choose 'On release' or 'Don’t remember'.")
      return
    }
    if (!user) return
    if (existingRating && !existingRating.id) {
      setError('This rating could not be identified. Close this form and try again.')
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const movieId = await ensureMovieInDb(movie, details)
      const watchedDate =
        dateMode === 'exact' ? exactDate : dateMode === 'release' ? details?.release_date ?? null : null

      await api('ratings', {
        method: 'POST',
        body: {
          id: existingRating?.id,
          movie_id: movieId,
          rating,
          description: description.trim() || null,
          watched_date: watchedDate,
          date_type: dateMode,
          is_private: isPrivate,
          ...(isSeries
            ? { series_status: seriesStatus, through_season: seriesStatus !== 'completed' && throughSeason ? Number(throughSeason) : null }
            : {}),
        },
      })

      onDone()
    } catch (err) {
      console.error(err)
      setError(
        err instanceof ApiError && err.code === 'already_rated'
          ? 'You already logged this title. Edit your rating from your profile instead.'
          : errorMessage(err, "That didn't save. Check your connection and try again."),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleRemove = async () => {
    if (!existingRating?.id) return
    if (!confirmingRemove) {
      setConfirmingRemove(true)
      return
    }
    setRemoving(true)
    setError(null)
    try {
      await api(`ratings/${existingRating.id}`, { method: 'DELETE' })
      onDone()
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Your rating wasn't removed. Check your connection and try again."))
      setConfirmingRemove(false)
    } finally {
      setRemoving(false)
    }
  }

  const fieldLabel = 'mb-2 block text-sm font-semibold'

  return (
    <Dialog onClose={onCancel} title={existingRating ? `Edit your rating of ${movie.title}` : `Log ${movie.title}`} pinnedFooter>
      <div className="flex items-start gap-4 border-b border-line p-6">
        {movie.poster_path ? (
          <img
            src={`${POSTER_BASE_URL}${movie.poster_path}`}
            alt=""
            className="h-24 w-16 rounded-lg object-cover shadow-poster"
          />
        ) : (
          <div className="flex h-24 w-16 items-center justify-center rounded-lg bg-raised text-[10px] text-ink-muted">
            No poster
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-display text-3xl font-extrabold leading-none">{movie.title}</p>
          <p className="mt-2 text-sm text-ink-muted">
            {movie.release_year || 'Unknown year'}, {movie.media_type === 'movie' ? 'film' : 'series'}
          </p>
        </div>
        <CloseButton onClick={onCancel} label="Cancel" />
      </div>

      <form
        className="space-y-6 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <div>
          <p id="rating-label" className={fieldLabel}>
            Your rating {ratingOptional && <span className="font-normal text-ink-muted">(optional while you’re still watching)</span>}
          </p>
          <StarRating value={rating} onChange={setRating} label="Your rating" />
          <p className="mt-2 text-xs text-ink-muted">
            <span className="[@media(pointer:fine)]:hidden">Tap or drag across the stars. Use − and + for half steps.</span>
            <span className="hidden [@media(pointer:fine)]:inline">Click or drag across the stars, or use the arrow keys. Half stars count.</span>
          </p>
        </div>

        <div>
          <label htmlFor="rating-notes" className={fieldLabel}>
            Notes <span className="font-normal text-ink-muted">(optional)</span>
          </label>
          <textarea
            id="rating-notes"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What stuck with you?"
            rows={3}
            className="w-full rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
          />
        </div>

        <fieldset>
          <legend className={fieldLabel}>
            When did you watch it? <span className="font-normal text-ink-muted">(optional)</span>
          </legend>
          <div className="inline-flex flex-wrap gap-1 rounded-full bg-raised p-1">
            {(['exact', 'release', 'unknown'] as DateMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={dateMode === mode}
                onClick={() => setDateMode(mode)}
                className={`min-h-11 rounded-full px-4 text-sm font-medium transition-colors ${
                  dateMode === mode ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {mode === 'exact' ? 'Pick a date' : mode === 'release' ? 'On release' : "Don't remember"}
              </button>
            ))}
          </div>

          {dateMode === 'exact' && (
            <input
              type="date"
              aria-label="Date watched"
              value={exactDate}
              onChange={(e) => setExactDate(e.target.value)}
              max={new Date().toISOString().split('T')[0]}
              className="mt-3 w-full rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
            />
          )}
          {dateMode === 'release' && (
            <p className="mt-2 text-sm text-ink-muted">
              {details?.release_date ? `Saved as ${details.release_date}` : 'Looking up the release date…'}
            </p>
          )}
        </fieldset>

        {isSeries && (
          <fieldset>
            <legend className={fieldLabel}>How far did you get?</legend>
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-raised p-1">
              {([
                ['completed', 'Finished it'],
                ['watching', 'Still watching'],
                ['dropped', 'Gave up'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={seriesStatus === value}
                  onClick={() => setSeriesStatus(value)}
                  className={`min-h-11 rounded-xl px-2 text-sm font-medium transition-colors ${seriesStatus === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {seriesStatus === 'completed' ? (
              <p className="mt-2 text-xs text-ink-muted">Every episode that has aired is ticked off for you.</p>
            ) : (
              <label className="mt-3 block text-sm font-medium">
                {seriesStatus === 'dropped' ? 'Where did you stop?' : 'How far are you?'}
                <select
                  value={throughSeason}
                  onChange={(event) => setThroughSeason(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-line-strong bg-raised px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  <option value="">Keep the episodes I’ve ticked</option>
                  {Array.from({ length: seasonCount }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      Through season {i + 1}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs font-normal text-ink-muted">
                  {seriesStatus === 'dropped' ? 'It leaves Continue watching. Your rating still counts.' : 'It stays in Continue watching so you can pick up where you left off.'}
                </span>
              </label>
            )}
          </fieldset>
        )}

        <fieldset>
          <legend className={fieldLabel}>Who can see this log</legend>
          <div className="inline-flex gap-1 rounded-full bg-raised p-1">
            {([
              [false, 'People I follow'],
              [true, 'Only me'],
            ] as const).map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={isPrivate === value}
                onClick={() => setIsPrivate(value)}
                className={`flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors ${
                  isPrivate === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {value && <LockIcon className="h-3.5 w-3.5" />}
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            {isPrivate
              ? 'Only you can see it. It still counts in your library and stats, but no one else sees it in the feed or on your profile.'
              : 'People you follow see it in their feed and on your profile, where they can react and reply.'}
          </p>
        </fieldset>

        <p role="alert" className={error ? 'rounded-xl bg-danger/10 px-3.5 py-2.5 text-sm text-danger' : 'sr-only'}>
          {error}
        </p>

        {/* Pinned so the one action this sheet exists for is always in reach on a phone */}
        <div className="sticky bottom-0 z-10 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/95 px-6 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 backdrop-blur sm:pb-4">
          {existingRating && (
            <div className="flex w-full flex-wrap items-center gap-x-2 sm:mr-auto sm:w-auto">
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={removing || submitting}
                className={`min-h-11 rounded-full px-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
                  confirmingRemove ? 'bg-danger text-canvas hover:bg-danger/90' : 'text-ink-muted hover:text-danger'
                }`}
              >
                {removing ? 'Removing…' : confirmingRemove ? 'Yes, remove it' : 'Remove rating'}
              </button>
              {confirmingRemove && !removing && (
                <span className="text-xs text-ink-muted">
                  Its likes and comments go too.{' '}
                  <button type="button" onClick={() => setConfirmingRemove(false)} className="min-h-11 px-1 font-semibold underline hover:text-ink">
                    Keep it
                  </button>
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onCancel}
            // Phones close with the header ✕, so the footer holds just the main button.
            className="hidden min-h-11 rounded-full px-4 text-sm font-semibold text-ink-muted transition-colors hover:bg-raised hover:text-ink sm:inline-flex sm:items-center"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-12 w-full rounded-full bg-brand px-6 text-base font-bold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-wait disabled:opacity-60 sm:w-auto"
          >
            {submitting ? 'Saving…' : existingRating ? 'Save rating' : ratingOptional && rating === null ? 'Save progress' : isSeries ? 'Log series' : 'Log film'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
