import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import PosterRail, { type PosterItem } from './PosterRail'
import type { SearchResult } from './MovieSearch'

const GENRES = ['action', 'adventure', 'animation', 'comedy', 'crime', 'documentary', 'drama', 'family', 'fantasy', 'horror', 'mystery', 'romance', 'sci-fi', 'thriller', 'war', 'western']
const DECADES = ['2020', '2010', '2000', '1990', '1980', '1970', '1960']
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Discover browse: pick a genre, decade and length; results update as you choose. */
export default function BrowseFilters({ onOpen }: { onOpen: (item: SearchResult) => void }) {
  const [type, setType] = useState<'movie' | 'tv'>('movie')
  const [genre, setGenre] = useState('')
  const [decade, setDecade] = useState('')
  const [length, setLength] = useState('')
  const [items, setItems] = useState<PosterItem[]>([])
  const [loading, setLoading] = useState(false)
  const active = !!(genre || decade || length)

  useEffect(() => {
    if (!active) {
      setItems([])
      return
    }
    let cancelled = false
    setLoading(true)
    const q = new URLSearchParams({ type, ...(genre && { genre }), ...(decade && { decade }), ...(length && type === 'movie' && { length }) })
    api<{ items: PosterItem[] }>(`browse?${q}`)
      .then(({ items: rows }) => !cancelled && setItems(rows))
      .catch(() => !cancelled && setItems([]))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [type, genre, decade, length, active])

  const select = 'rounded-full border border-line-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink focus:border-brand focus:outline-none'

  return (
    <section aria-labelledby="browse-title" className="rounded-2xl border border-line bg-surface/50 p-4 sm:p-5">
      <h2 id="browse-title" className="font-display text-3xl font-extrabold">Browse</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Type" className="inline-flex gap-1 rounded-full bg-raised p-1">
          {(['movie', 'tv'] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={type === value} onClick={() => setType(value)}
              className={`min-h-11 rounded-full px-3.5 text-sm font-semibold transition-colors ${type === value ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}>
              {value === 'movie' ? 'Films' : 'Series'}
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="browse-genre">Genre</label>
        <select id="browse-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className={select}>
          <option value="">Any genre</option>
          {GENRES.map((g) => <option key={g} value={g}>{label(g)}</option>)}
        </select>
        <label className="sr-only" htmlFor="browse-decade">Decade</label>
        <select id="browse-decade" value={decade} onChange={(e) => setDecade(e.target.value)} className={select}>
          <option value="">Any decade</option>
          {DECADES.map((d) => <option key={d} value={d}>{d}s</option>)}
        </select>
        {type === 'movie' && (
          <>
            <label className="sr-only" htmlFor="browse-length">Length</label>
            <select id="browse-length" value={length} onChange={(e) => setLength(e.target.value)} className={select}>
              <option value="">Any length</option>
              <option value="short">Under 1h40</option>
              <option value="medium">1h40 to 2h20</option>
              <option value="long">Over 2h20</option>
            </select>
          </>
        )}
        {active && (
          <button type="button" onClick={() => { setGenre(''); setDecade(''); setLength('') }} className="min-h-11 rounded-full px-3 py-2 text-sm font-semibold text-ink-muted hover:text-ink">
            Clear
          </button>
        )}
      </div>
      {active ? (
        <div className="mt-5">
          <PosterRail title="Results" subtitle="Most popular first." items={items} loading={loading} onOpen={onOpen} layout="grid" emptyText="Nothing matches those filters. Try a wider decade or another genre." />
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">Pick a genre, decade or length to find something specific.</p>
      )}
    </section>
  )
}
