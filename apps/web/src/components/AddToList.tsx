import { useEffect, useRef, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { useToast } from '../lib/Toast'

interface MyList {
  id: string
  name: string
  is_private: boolean
  item_count: number
  contains: boolean
}

/** "Add to list" button for a title's page: tick lists to add or remove, or create a new one. */
export default function AddToList({ movieId, title, ensureMovieId }: { movieId: string | null; title: string; ensureMovieId: () => Promise<string> }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [lists, setLists] = useState<MyList[] | null>(null)
  const [id, setId] = useState<string | null>(movieId)
  const [newName, setNewName] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => setId(movieId), [movieId])

  const load = async (mid: string | null) => {
    const data = await api<{ lists: MyList[] }>(`my-lists${mid ? `?movie_id=${mid}` : ''}`)
    setLists(data.lists)
  }

  useEffect(() => {
    if (!open) return
    void load(id).catch(() => setLists([]))
    const onDown = (event: PointerEvent) => !rootRef.current?.contains(event.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const resolveId = async () => {
    if (id) return id
    const created = await ensureMovieId()
    setId(created)
    return created
  }

  const toggle = async (list: MyList) => {
    try {
      const mid = await resolveId()
      setLists((all) => all?.map((l) => (l.id === list.id ? { ...l, contains: !l.contains } : l)) ?? null)
      await api(`lists/${list.id}/items`, { method: 'PUT', body: { movie_id: mid, add: !list.contains } })
      toast(list.contains ? `Removed from ${list.name}` : `Added ${title} to ${list.name}`)
    } catch (error) {
      toast(errorMessage(error, 'That didn’t save.'), { tone: 'error' })
      void load(id)
    }
  }

  const create = async () => {
    const name = newName.trim()
    if (!name) return
    try {
      const mid = await resolveId()
      const { id: listId } = await api<{ id: string }>('lists', { method: 'POST', body: { name } })
      await api(`lists/${listId}/items`, { method: 'PUT', body: { movie_id: mid, add: true } })
      setNewName('')
      toast(`Added ${title} to ${name}`)
      void load(mid)
    } catch (error) {
      toast(errorMessage(error, 'The list wasn’t created.'), { tone: 'error' })
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold text-ink transition-colors hover:border-ink-muted"
      >
        Add to list
      </button>
      {open && (
        <div className="toast-in absolute bottom-full left-0 z-30 mb-2 w-72 max-w-[calc(100vw-3rem)] overflow-hidden rounded-2xl border border-line bg-surface shadow-dialog">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">Your lists</p>
          <ul className="max-h-56 overflow-y-auto">
            {lists === null ? (
              <li className="px-4 py-3 text-sm text-ink-muted">Loading…</li>
            ) : lists.length === 0 ? (
              <li className="px-4 py-3 text-sm text-ink-muted">No lists yet. Make your first below.</li>
            ) : (
              lists.map((list) => (
                <li key={list.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-raised">
                    <input type="checkbox" checked={list.contains} onChange={() => void toggle(list)} className="h-4 w-4 accent-[rgb(var(--brand))]" />
                    <span className="min-w-0 flex-1 truncate">{list.name}</span>
                    <span className="text-xs text-ink-muted tabular">{list.item_count}</span>
                  </label>
                </li>
              ))
            )}
          </ul>
          <form className="flex gap-2 border-t border-line p-2" onSubmit={(event) => { event.preventDefault(); void create() }}>
            <label htmlFor="new-list" className="sr-only">New list name</label>
            <input id="new-list" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} placeholder="New list…"
              className="min-h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-raised px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none" />
            <button type="submit" className="min-h-11 rounded-full bg-brand px-3.5 text-sm font-bold text-on-brand">Create</button>
          </form>
        </div>
      )}
    </div>
  )
}
