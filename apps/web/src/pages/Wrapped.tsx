import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import { useLogFlow } from '../lib/LogFlow'
import { usePageTitle } from '../lib/usePageTitle'
import { toSearchResult, type PosterItem } from '../components/PosterRail'

interface WrappedData {
  year: number
  titles: number
  films: number
  series: number
  average: number | null
  hours: number
  episodes: number
  best: (PosterItem & { rating: number })[]
  genres: { name: string; count: number }[]
  months: number[]
  binge: { episodes: number; day: string } | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Your year in film and TV. */
export default function Wrapped() {
  const [params, setParams] = useSearchParams()
  const thisYear = new Date().getFullYear()
  const year = Number(params.get('year')) || thisYear
  usePageTitle(`${year} wrapped`)
  const { openTitle } = useLogFlow()
  const [data, setData] = useState<WrappedData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    api<WrappedData>(`wrapped?year=${year}`)
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((err) => setError(errorMessage(err, 'Your year didn’t load. Try again.')))
  }, [year])

  const peak = data ? Math.max(...data.months, 1) : 1
  const busiest = data ? data.months.indexOf(Math.max(...data.months)) : -1

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <header className="hero-in flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-[clamp(3rem,10vw,6rem)] font-black uppercase leading-[0.85]">
          Your <span className="text-brand">{year}</span>
        </h1>
        <label className="text-sm font-semibold">
          <span className="sr-only">Year</span>
          <select
            value={year}
            onChange={(event) => setParams({ year: event.target.value })}
            className="min-h-11 rounded-full border border-line-strong bg-surface px-3.5 py-2 text-sm text-ink focus:border-brand focus:outline-none"
          >
            {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </header>

      {error ? (
        <p role="alert" className="mt-8 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>
      ) : !data ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-3" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div>
      ) : data.titles === 0 && data.episodes === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-2xl font-extrabold">Nothing logged in {year}</p>
          <p className="mt-1 text-sm text-ink-muted">Logs with a watch date in {year} (or logged that year) show up here.</p>
        </div>
      ) : (
        <>
          <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
            {[
              ['Hours watched', `${data.hours}h`],
              ['Titles logged', data.titles],
              ['Films / series', `${data.films} / ${data.series}`],
              ['Episodes', data.episodes],
              ['Average score', data.average?.toFixed(1) ?? '–'],
              ['Busiest month', busiest >= 0 && data.months[busiest] > 0 ? MONTHS[busiest] : '–'],
            ].map(([label, value]) => (
              <div key={label} className="bg-surface px-5 py-5">
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="mt-1 font-display text-4xl font-extrabold tabular">{value}</dd>
              </div>
            ))}
          </dl>

          {data.best.length > 0 && (
            <section className="mt-12" aria-labelledby="best">
              <h2 id="best" className="font-display text-3xl font-extrabold">Your best of {year}</h2>
              <ol className="mt-5 poster-grid">
                {data.best.map((item, i) => (
                  <li key={item.tmdb_id}>
                    <button type="button" onClick={() => openTitle(toSearchResult(item))} className="block w-full rounded-xl text-left">
                      <span className="poster relative block aspect-[2/3] overflow-hidden rounded-xl bg-raised shadow-poster">
                        {item.poster_path && <img src={`https://image.tmdb.org/t/p/w342${item.poster_path}`} alt="" className="h-full w-full object-cover" />}
                        <span className="absolute left-2 top-1 font-display text-5xl font-black text-white drop-shadow" aria-hidden="true">{i + 1}</span>
                        <span className="ticket absolute right-2 top-2 text-sm">{item.rating.toFixed(1)}</span>
                      </span>
                      <span className="mt-2 block truncate text-sm font-semibold">{item.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="mt-12 grid gap-8 md:grid-cols-2">
            <div>
              <h2 className="font-display text-2xl font-extrabold">Month by month</h2>
              <div className="mt-4 flex h-40 items-end gap-1.5" role="img" aria-label={`Titles logged per month: ${data.months.map((n, i) => `${MONTHS[i]} ${n}`).join(', ')}`}>
                {data.months.map((n, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <div className={`w-full rounded-t-md ${i === busiest && n > 0 ? 'bg-brand' : 'bg-brand/35'}`} style={{ height: `${(n / peak) * 100}%`, minHeight: n ? 4 : 0 }} />
                    <span className="text-[10px] text-ink-muted">{MONTHS[i][0]}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h2 className="font-display text-2xl font-extrabold">Your year in a sentence</h2>
              <ul className="mt-4 space-y-2 text-ink-muted">
                {data.genres.length > 0 && <li>Mostly <strong className="text-ink">{data.genres.map((g) => g.name).join(', ')}</strong>.</li>}
                {data.binge && data.binge.episodes > 1 && (
                  <li>Biggest binge: <strong className="text-ink">{data.binge.episodes} episodes</strong> on {new Date(data.binge.day).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}.</li>
                )}
                {data.average != null && <li>You scored things <strong className="text-ink">{data.average.toFixed(1)}</strong> on average.</li>}
              </ul>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
