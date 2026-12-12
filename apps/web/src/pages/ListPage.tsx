import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../lib/api'
import { useLogFlow } from '../lib/LogFlow'
import { useToast } from '../lib/Toast'
import { usePageTitle } from '../lib/usePageTitle'
import LockIcon from '../components/LockIcon'
import { toSearchResult, type PosterItem } from '../components/PosterRail'

export interface ListSummary {
  id: string
  name: string
  description: string | null
  is_private: boolean
  item_count: number
  covers: string[]
  owner: { username: string; display_name: string | null }
}

/** One custom list. Owners can rename, describe, make private, remove titles or delete it. */
export default function ListPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { openTitle, version } = useLogFlow()
  const [list, setList] = useState<ListSummary | null>(null)
  const [items, setItems] = useState<(PosterItem & { id: string })[]>([])
  const [own, setOwn] = useState(false)
  const [missing, setMissing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: '', description: '', is_private: false })
  usePageTitle(list?.name ?? 'List')

  const load = useCallback(async () => {
    try {
      const data = await api<{ list: ListSummary; own: boolean; items: (PosterItem & { id: string })[] }>(`lists/${id}`)
      setList(data.list)
      setOwn(data.own)
      setItems(data.items)
      setForm({ name: data.list.name, description: data.list.description ?? '', is_private: data.list.is_private })
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 400)) setMissing(true)
      else toast(errorMessage(error, 'This list didn’t load.'), { tone: 'error' })
    }
  }, [id, toast])

  useEffect(() => {
    void load()
  }, [load, version])

  const save = async () => {
    try {
      await api(`lists/${id}`, { method: 'PATCH', body: form })
      setEditing(false)
      toast('List saved')
      void load()
    } catch (error) {
      toast(errorMessage(error, 'The list didn’t save.'), { tone: 'error' })
    }
  }

  const remove = async (item: PosterItem & { id: string }) => {
    setItems((all) => all.filter((x) => x.id !== item.id))
    try {
      await api(`lists/${id}/items`, { method: 'PUT', body: { movie_id: item.id, add: false } })
      toast(`${item.title} removed from the list`, {
        action: { label: 'Undo', onClick: () => void api(`lists/${id}/items`, { method: 'PUT', body: { movie_id: item.id, add: true } }).then(load) },
      })
    } catch (error) {
      void load()
      toast(errorMessage(error, 'That didn’t save.'), { tone: 'error' })
    }
  }

  const destroy = async () => {
    if (!window.confirm(`Delete “${list?.name}”? The titles stay in your library.`)) return
    await api(`lists/${id}`, { method: 'DELETE' })
    toast('List deleted')
    navigate('/library?tab=lists', { replace: true })
  }

  if (missing) {
    return (
      <div className="mx-auto max-w-xl px-6 py-20 text-center">
        <h1 className="font-display text-4xl font-extrabold">List not found</h1>
        <p className="mt-2 text-ink-muted">It may be private, or it was deleted.</p>
        <Link to="/library?tab=lists" className="inline-flex min-h-11 items-center mt-5 rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-on-brand">Your lists</Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      {!list ? (
        <div className="skeleton h-16 w-72 rounded-lg" />
      ) : editing ? (
        <form className="max-w-xl space-y-3" onSubmit={(event) => { event.preventDefault(); void save() }}>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} required aria-label="List name"
            className="w-full rounded-xl border border-line-strong bg-raised px-4 py-2.5 font-display text-2xl font-extrabold text-ink focus:border-brand focus:outline-none" />
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={500} rows={2} placeholder="What’s this list about?" aria-label="Description"
            className="w-full rounded-xl border border-line-strong bg-raised px-4 py-2.5 text-sm text-ink focus:border-brand focus:outline-none" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_private} onChange={(e) => setForm({ ...form, is_private: e.target.checked })} /> Only me</label>
          <div className="flex gap-2">
            <button type="submit" className="min-h-11 rounded-full bg-brand px-5 py-2 text-sm font-bold text-on-brand">Save list</button>
            <button type="button" onClick={() => setEditing(false)} className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-ink-muted">Cancel</button>
          </div>
        </form>
      ) : (
        <header className="hero-in flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-3 font-display text-[clamp(2.5rem,7vw,4.5rem)] font-black uppercase leading-[0.9]">
              {list.name}
              {list.is_private && <LockIcon className="h-6 w-6 shrink-0 text-ink-muted" />}
            </h1>
            <p className="mt-2 text-sm text-ink-muted">
              By <Link to={`/profile/${list.owner.username}`} className="font-semibold text-ink hover:underline">{list.owner.display_name || list.owner.username}</Link>, {items.length} {items.length === 1 ? 'title' : 'titles'}
            </p>
            {list.description && <p className="mt-2 max-w-2xl text-ink-muted">{list.description}</p>}
          </div>
          {own && (
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-full border border-line px-4 py-2 text-sm font-semibold hover:border-ink-muted">Edit list</button>
              <button type="button" onClick={() => void destroy()} className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/10">Delete</button>
            </div>
          )}
        </header>
      )}

      {list && (items.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-ink-muted">
          {own ? 'Empty for now. Open any title and choose Add to list.' : 'Nothing on this list yet.'}
        </p>
      ) : (
        <ul className="poster-grid mt-8">
          {items.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => openTitle(toSearchResult(item))} className="block w-full rounded-xl text-left">
                <span className="poster block aspect-[2/3] overflow-hidden rounded-xl bg-raised shadow-poster">
                  {item.poster_path && <img src={`https://image.tmdb.org/t/p/w342${item.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
                </span>
                <span className="mt-2 block truncate text-sm font-semibold">{item.title}</span>
                <span className="block text-xs text-ink-muted">{item.release_year ?? 'Year unknown'}</span>
              </button>
              {own && (
                <button type="button" onClick={() => void remove(item)} aria-label={`Remove ${item.title} from this list`} className="mt-1 text-xs font-medium text-ink-muted hover:text-danger">
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
