import { useEffect, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { useMe } from '../lib/MeContext'
import { useLogFlow } from '../lib/LogFlow'
import { usePageTitle } from '../lib/usePageTitle'
import { pickRandom } from '../lib/library'
import Avatar from '../components/Avatar'
import type { Person } from '../components/PersonRow'
import { toSearchResult, type PosterItem } from '../components/PosterRail'

interface Candidate {
  movie: PosterItem & { id: string }
  wanted_by: number
  names: string[]
}

/** Pick friends, see what's on everyone's watchlists that none of you has seen, let the projector choose. */
export default function MovieNight() {
  usePageTitle('Movie night')
  const { me } = useMe()
  const { openTitle } = useLogFlow()
  const [friends, setFriends] = useState<Person[]>([])
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [titles, setTitles] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState<Candidate | null>(null)

  useEffect(() => {
    if (!me) return
    api<{ people: Person[] }>(`profiles/${encodeURIComponent(me.username)}/following`)
      .then(({ people }) => setFriends(people))
      .catch(() => setFriends([]))
  }, [me])

  useEffect(() => {
    setLoading(true)
    setPick(null)
    api<{ titles: Candidate[] }>(`movie-night?with=${[...chosen].join(',')}`)
      .then(({ titles: rows }) => {
        setTitles(rows)
        setError(null)
      })
      .catch((err) => setError(errorMessage(err, 'Suggestions didn’t load. Try again.')))
      .finally(() => setLoading(false))
  }, [chosen])

  const toggle = (id: string) =>
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(id)) next.delete(id)
      else if (next.size < 8) next.add(id)
      return next
    })

  const party = chosen.size + 1
  const everyone = titles.filter((t) => t.wanted_by === party && party > 1)

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <header className="hero-in max-w-2xl">
        <h1 className="font-display text-[clamp(3rem,8vw,5rem)] font-black uppercase leading-[0.85]">Movie night</h1>
        <p className="mt-3 text-ink-muted">Pick who’s watching. You’ll see titles from your watchlists that none of you has seen yet, the ones most of you want first.</p>
      </header>

      <section aria-labelledby="who" className="mt-8">
        <h2 id="who" className="text-sm font-semibold text-ink-muted">Who’s watching</h2>
        {friends.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">Follow friends to plan a night together. For now, here’s your own watchlist.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {friends.map((friend) => {
              const on = chosen.has(friend.id)
              return (
                <li key={friend.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(friend.id)}
                    className={`min-h-11 flex items-center gap-2 rounded-full border pl-1 pr-3.5 text-sm font-semibold transition-colors ${on ? 'border-brand bg-brand/15 text-ink' : 'border-line text-ink-muted hover:text-ink'}`}
                  >
                    <Avatar url={friend.avatar_url} name={friend.display_name || friend.username} className="h-7 w-7 text-xs" />
                    {friend.display_name || friend.username}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="mt-8 rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex-1">
            <h2 className="font-display text-2xl font-extrabold">Can’t agree?</h2>
            <p className="mt-1 text-sm text-ink-muted">
              {everyone.length > 0 ? `${everyone.length} ${everyone.length === 1 ? 'title is' : 'titles are'} on everyone’s list.` : 'Let the projector choose from the list below.'}
            </p>
          </div>
          <button
            type="button"
            disabled={titles.length === 0}
            onClick={() => setPick(pickRandom(everyone.length > 0 ? everyone : titles.slice(0, 10)))}
            className="min-h-11 rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:bg-brand-hover disabled:opacity-50"
          >
            {pick ? 'Pick another' : 'Pick for us'}
          </button>
        </div>
        {pick && (
          <button type="button" onClick={() => openTitle(toSearchResult(pick.movie))} className="spotlight-in mt-4 flex w-full items-center gap-4 rounded-xl text-left" aria-live="polite">
            <span className="h-28 w-20 shrink-0 overflow-hidden rounded-lg bg-raised shadow-poster">
              {pick.movie.poster_path && <img src={`https://image.tmdb.org/t/p/w200${pick.movie.poster_path}`} alt="" className="h-full w-full object-cover" />}
            </span>
            <span>
              <span className="block text-xs font-semibold text-brand">Tonight’s feature</span>
              <span className="block font-display text-2xl font-extrabold leading-tight">{pick.movie.title}</span>
              <span className="block text-sm text-ink-muted">Wanted by {pick.names.join(', ')}</span>
            </span>
          </button>
        )}
      </section>

      <section className="mt-10" aria-label="Candidates">
        {error ? (
          <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>
        ) : loading ? (
          <div className="poster-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton aspect-[2/3] rounded-xl" />)}</div>
        ) : titles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-ink-muted">
            Nothing yet. Add titles to your watchlists and they’ll show up here.
          </div>
        ) : (
          <ul className="poster-grid">
            {titles.map((t) => (
              <li key={t.movie.id}>
                <button type="button" onClick={() => openTitle(toSearchResult(t.movie))} className="block w-full rounded-xl text-left">
                  <span className="poster relative block aspect-[2/3] overflow-hidden rounded-xl bg-raised shadow-poster">
                    {t.movie.poster_path && <img src={`https://image.tmdb.org/t/p/w342${t.movie.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    {party > 1 && <span className="ticket absolute left-2 top-2 text-sm">{t.wanted_by}/{party}</span>}
                  </span>
                  <span className="mt-2 block truncate text-sm font-semibold">{t.movie.title}</span>
                  <span className="block truncate text-xs text-ink-muted">{t.names.join(', ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
