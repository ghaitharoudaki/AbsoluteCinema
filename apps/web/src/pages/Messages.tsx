import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import Dialog, { CloseButton } from '../components/Dialog'
import MovieSearch from '../components/MovieSearch'
import { toSearchResult, type PosterItem } from '../components/PosterRail'
import { api, errorMessage } from '../lib/api'
import { announceMessagesChanged, useFriends } from '../lib/friends'
import { timeAgo } from '../lib/library'
import { useLogFlow } from '../lib/LogFlow'
import { ensureMovieInDb } from '../lib/movies'
import { useToast } from '../lib/Toast'
import { usePageTitle } from '../lib/usePageTitle'

interface Conversation {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  body: string | null
  from_me: boolean
  created_at: string
  movie_title: string | null
  unread: number
}

interface Message {
  id: string
  from_me: boolean
  body: string | null
  created_at: string
  read_at: string | null
  movie: (PosterItem & { id: string }) | null
  my_rating: number | null
  pending?: boolean
}

interface Partner {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
}

interface ThreadData {
  partner: Partner
  canMessage: boolean
  messages: Message[]
  hasMore: boolean
}

const whenVisible = (fn: () => void, ms: number) => {
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') fn()
  }, ms)
  return () => window.clearInterval(timer)
}

/** Chats with friends: text and titles in one thread. Two panes on desktop, list then thread on phones. */
export default function Messages() {
  const { username } = useParams<{ username: string }>()
  usePageTitle(username ? `Chat with ${username}` : 'Messages')
  const [conversations, setConversations] = useState<Conversation[] | null>(null)

  const loadConversations = useCallback(() => {
    api<{ conversations: Conversation[] }>('conversations')
      .then(({ conversations: rows }) => setConversations(rows))
      .catch(() => setConversations((rows) => rows ?? []))
  }, [])

  useEffect(() => {
    loadConversations()
    return whenVisible(loadConversations, 15000)
  }, [loadConversations])

  return (
    <div className="mx-auto max-w-6xl px-0 sm:px-6 sm:py-6">
      <div className="grid h-[calc(100dvh-8.75rem)] grid-cols-[minmax(0,1fr)] overflow-hidden border-line bg-surface sm:rounded-2xl sm:border md:h-[calc(100dvh-7.5rem)] md:grid-cols-[20rem_minmax(0,1fr)]">
        <aside className={`min-h-0 flex-col border-line md:flex md:border-r ${username ? 'hidden' : 'flex'}`}>
          <ConversationList conversations={conversations} active={username} />
        </aside>
        <section className={`min-h-0 flex-col md:flex ${username ? 'flex' : 'hidden'}`}>
          {username ? (
            <Thread key={username.toLowerCase()} username={username} onChanged={loadConversations} />
          ) : (
            <div className="m-auto max-w-xs px-6 text-center">
              <p className="font-display text-3xl font-extrabold">Pick a chat</p>
              <p className="mt-2 text-sm text-ink-muted">Send friends a title with a note, or just talk about what you watched.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function preview(c: Conversation) {
  const text = c.body ? c.body : c.movie_title ? `Sent ${c.movie_title}` : ''
  const withTitle = c.body && c.movie_title ? `${c.movie_title}: ${c.body}` : text
  return `${c.from_me ? 'You: ' : ''}${withTitle}`
}

function ConversationList({ conversations, active }: { conversations: Conversation[] | null; active?: string }) {
  const [picking, setPicking] = useState(false)
  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
        <h1 className="font-display text-3xl font-extrabold">Messages</h1>
        <button type="button" onClick={() => setPicking(true)} className="min-h-11 rounded-full bg-brand px-4 py-2 text-sm font-bold text-on-brand hover:bg-brand-hover">
          New chat
        </button>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2" aria-label="Chats">
        {conversations === null ? (
          Array.from({ length: 5 }, (_, i) => <li key={i} className="skeleton m-1 h-16 rounded-xl" />)
        ) : conversations.length === 0 ? (
          <li className="px-4 py-10 text-center text-sm text-ink-muted">
            No chats yet. Start one, or use <span className="font-semibold text-ink">Recommend</span> on any title.
          </li>
        ) : (
          conversations.map((c) => {
            const name = c.display_name || c.username
            const isActive = active?.toLowerCase() === c.username.toLowerCase()
            return (
              <li key={c.id}>
                <Link
                  to={`/messages/${c.username}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors ${isActive ? 'bg-raised' : 'hover:bg-raised/60'}`}
                >
                  <Avatar url={c.avatar_url} name={name} className="h-11 w-11 shrink-0 text-sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={`truncate text-sm ${c.unread > 0 ? 'font-bold' : 'font-semibold'}`}>{name}</span>
                      <time dateTime={c.created_at} className="ml-auto shrink-0 text-[11px] text-ink-muted">{timeAgo(c.created_at)}</time>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`truncate text-sm ${c.unread > 0 ? 'font-semibold text-ink' : 'text-ink-muted'}`}>{preview(c)}</span>
                      {c.unread > 0 && (
                        <span className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-bold text-on-brand tabular">
                          {c.unread}
                          <span className="sr-only"> unread</span>
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })
        )}
      </ul>
      {picking && <NewChatDialog onClose={() => setPicking(false)} />}
    </>
  )
}

function NewChatDialog({ onClose }: { onClose: () => void }) {
  const people = useFriends()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = (people ?? []).filter((p) => !needle || p.username.toLowerCase().includes(needle) || (p.display_name ?? '').toLowerCase().includes(needle))
  return (
    <Dialog onClose={onClose} title="New chat">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <p className="font-display text-2xl font-extrabold">New chat</p>
        <CloseButton onClick={onClose} />
      </div>
      <div className="space-y-3 p-5">
        {people === null ? (
          <div className="space-y-2" aria-busy="true">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-12 rounded-xl" />)}</div>
        ) : people.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
            You can chat with your followers and people you follow. <Link to="/people" className="font-semibold text-brand">Find friends</Link>
          </p>
        ) : (
          <>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your followers and following"
              aria-label="Search people"
              className="min-h-11 w-full rounded-full border border-line-strong bg-raised px-4 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <ul className="max-h-72 space-y-1 overflow-y-auto overscroll-contain">
              {shown.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      navigate(`/messages/${p.username}`)
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-raised"
                  >
                    <Avatar url={p.avatar_url} name={p.display_name || p.username} className="h-9 w-9 text-xs" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{p.display_name || p.username}</span>
                      <span className="block truncate text-xs text-ink-muted">@{p.username}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  )
}

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(Date.now() - 864e5)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

function Thread({ username, onChanged }: { username: string; onChanged: () => void }) {
  const toast = useToast()
  const { openTitle } = useLogFlow()
  const [data, setData] = useState<Omit<ThreadData, 'messages'> | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [picking, setPicking] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [loadingOlder, setLoadingOlder] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottom = useRef(true)
  const unreadSeen = useRef(false)

  const load = useCallback(async () => {
    try {
      const thread = await api<ThreadData>(`messages/${encodeURIComponent(username)}`)
      const { messages: latest, ...rest } = thread
      setData(rest)
      setError(null)
      setMessages((prev) => {
        // Keep older pages you've loaded and anything still sending; replace the latest window.
        const cutoff = latest[0]?.created_at
        const older = thread.hasMore && cutoff ? prev.filter((m) => !m.pending && m.created_at < cutoff) : []
        return [...older, ...latest, ...prev.filter((m) => m.pending)]
      })
      if (!unreadSeen.current) {
        unreadSeen.current = true
        announceMessagesChanged()
        onChanged()
      }
    } catch (err) {
      setError(errorMessage(err, 'This chat didn’t load. Try again.'))
    }
  }, [username, onChanged])

  useEffect(() => {
    void load()
    return whenVisible(() => void load(), 4000)
  }, [load])

  // Follow new messages when you're at the bottom; stay put while you read older ones.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  const onScroll = () => {
    const el = scrollRef.current
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const loadOlder = async () => {
    const first = messages.find((m) => !m.pending)
    if (!first) return
    setLoadingOlder(true)
    const el = scrollRef.current
    const fromBottom = el ? el.scrollHeight - el.scrollTop : 0
    try {
      const page = await api<ThreadData>(`messages/${encodeURIComponent(username)}?before=${encodeURIComponent(first.created_at)}`)
      stickToBottom.current = false
      setMessages((prev) => [...page.messages.filter((m) => !prev.some((x) => x.id === m.id)), ...prev])
      setData((d) => (d ? { ...d, hasMore: page.hasMore } : d))
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - fromBottom
      })
    } catch (err) {
      toast(errorMessage(err, 'Earlier messages didn’t load.'), { tone: 'error' })
    } finally {
      setLoadingOlder(false)
    }
  }

  const send = async (payload: { body?: string; movie_id?: string }, optimistic: Partial<Message>) => {
    const tempId = `tmp-${Date.now()}`
    stickToBottom.current = true
    setMessages((prev) => [
      ...prev,
      { id: tempId, from_me: true, body: payload.body ?? null, created_at: new Date().toISOString(), read_at: null, movie: null, my_rating: null, pending: true, ...optimistic },
    ])
    try {
      const { message } = await api<{ message: Message }>('messages', { method: 'POST', body: { to: username, ...payload } })
      setMessages((prev) => prev.map((m) => (m.id === tempId ? message : m)))
      onChanged()
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      if (payload.body) setDraft(payload.body)
      toast(errorMessage(err, 'That didn’t send. Try again.'), { tone: 'error' })
    }
  }

  const sendText = () => {
    const body = draft.trim()
    if (!body) return
    setDraft('')
    void send({ body }, { body })
    inputRef.current?.focus()
  }

  const remove = async (id: string) => {
    setSelected(null)
    const before = messages
    setMessages((prev) => prev.filter((m) => m.id !== id))
    try {
      await api(`message/${id}`, { method: 'DELETE' })
      onChanged()
    } catch {
      setMessages(before)
      toast('That message couldn’t be deleted.', { tone: 'error' })
    }
  }

  const save = async (m: Message) => {
    if (!m.movie) return
    try {
      await api('watchlist', { method: 'POST', body: { movie_id: m.movie.id } })
      setSaved((s) => new Set(s).add(m.id))
      toast(`${m.movie.title} saved to your watchlist`)
    } catch (err) {
      toast(errorMessage(err, 'That didn’t save. Try again.'), { tone: 'error' })
    }
  }

  // Grow the box with what you type, up to about five lines.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`
  }, [draft])

  const partner = data?.partner
  const name = partner ? partner.display_name || partner.username : username
  const lastSeenId = [...messages].reverse().find((m) => m.from_me && !m.pending)?.id

  return (
    <>
      <header className="flex items-center gap-3 border-b border-line px-3 py-2.5 sm:px-4">
        <Link to="/messages" className="flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink md:hidden" aria-label="All chats">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" /></svg>
        </Link>
        <Link to={`/profile/${partner?.username ?? username}`} className="flex min-w-0 items-center gap-3 rounded-full">
          <Avatar url={partner?.avatar_url} name={name} className="h-10 w-10 text-sm" />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{name}</span>
            <span className="block truncate text-xs text-ink-muted">@{partner?.username ?? username}</span>
          </span>
        </Link>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5" aria-live="polite" aria-busy={!data}>
        {error && !data ? (
          <div role="alert" className="m-auto max-w-xs py-10 text-center text-sm text-danger">
            {error}
            <button type="button" onClick={() => void load()} className="min-h-11 mt-3 block w-full rounded-full border border-danger/40 font-semibold">Try again</button>
          </div>
        ) : !data ? (
          <div className="space-y-3">{['w-2/3', 'ml-auto w-1/2', 'w-3/5'].map((w, i) => <div key={i} className={`skeleton h-12 rounded-2xl ${w}`} />)}</div>
        ) : (
          <>
            {data.hasMore && (
              <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="min-h-11 mx-auto mb-4 block rounded-full border border-line px-4 text-sm font-semibold text-ink-muted hover:text-ink disabled:opacity-60">
                {loadingOlder ? 'Loading…' : 'Load earlier messages'}
              </button>
            )}
            {messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Avatar url={partner?.avatar_url} name={name} className="h-16 w-16 text-xl" />
                <p className="mt-3 font-display text-2xl font-extrabold">Say hi to {name}</p>
                <p className="mt-1 max-w-xs text-sm text-ink-muted">Or send a title you think they’ll love with the film button below.</p>
              </div>
            )}
            <ol className="space-y-1.5">
              {messages.map((m, i) => {
                const prev = messages[i - 1]
                const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
                const grouped = prev && !newDay && prev.from_me === m.from_me && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60000
                const isSelected = selected === m.id
                return (
                  <li key={m.id} className={grouped ? '' : 'pt-2'}>
                    {newDay && <p className="mb-3 mt-2 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{dayLabel(m.created_at)}</p>}
                    <div className={`group flex items-end gap-2 ${m.from_me ? 'flex-row-reverse' : ''}`}>
                      <div
                        onClick={() => m.from_me && !m.pending && setSelected(isSelected ? null : m.id)}
                        className={`max-w-[80%] overflow-hidden rounded-2xl sm:max-w-[65%] ${m.from_me ? 'rounded-br-md bg-brand text-on-brand' : 'rounded-bl-md bg-raised text-ink'} ${m.pending ? 'opacity-60' : ''}`}
                      >
                        {m.movie && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              openTitle(toSearchResult(m.movie!))
                            }}
                            className={`flex w-64 max-w-full gap-3 p-2 text-left ${m.body ? (m.from_me ? 'border-b border-on-brand/20' : 'border-b border-line') : ''}`}
                          >
                            <span className="h-24 w-16 shrink-0 overflow-hidden rounded-lg bg-canvas/30">
                              {m.movie.poster_path && <img src={`https://image.tmdb.org/t/p/w200${m.movie.poster_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
                            </span>
                            <span className="min-w-0 py-1">
                              <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-75">{m.from_me ? 'You recommended' : 'Recommended'}</span>
                              <span className="mt-0.5 line-clamp-2 block font-semibold leading-snug">{m.movie.title}</span>
                              <span className="block text-xs opacity-75">{m.movie.release_year ?? ''}{m.movie.media_type === 'tv' ? ', series' : ''}</span>
                            </span>
                          </button>
                        )}
                        {m.body && <p className="whitespace-pre-wrap break-words px-3.5 py-2 text-[15px] leading-snug">{m.body}</p>}
                      </div>
                      {m.from_me && !m.pending && (
                        <button
                          type="button"
                          onClick={() => void remove(m.id)}
                          className={`min-h-11 shrink-0 rounded-full px-2 text-sm font-semibold text-ink-muted hover:text-danger focus:opacity-100 ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                        >
                          Delete<span className="sr-only"> message</span>
                        </button>
                      )}
                    </div>
                    {m.movie && !m.from_me && (
                      <div className="ml-1 mt-1 flex gap-2 text-xs">
                        {m.my_rating != null ? (
                          <span className="rounded-full bg-raised px-2.5 py-1 font-semibold text-ink-muted tabular">You rated it {Number(m.my_rating).toFixed(1)}</span>
                        ) : saved.has(m.id) ? (
                          <span className="rounded-full bg-raised px-2.5 py-1 font-semibold text-ink-muted">On your watchlist</span>
                        ) : (
                          <button type="button" onClick={() => void save(m)} className="min-h-11 rounded-full border border-line px-2.5 font-semibold text-ink hover:border-ink-muted">
                            Save to watchlist
                          </button>
                        )}
                      </div>
                    )}
                    {m.id === lastSeenId && (
                      <p className="mr-1 mt-1 text-right text-[11px] text-ink-muted">{m.read_at ? 'Seen' : 'Sent'} {timeAgo(m.created_at).toLowerCase()}</p>
                    )}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>

      {data && !data.canMessage ? (
        <p className="border-t border-line px-4 py-4 text-center text-sm text-ink-muted">
          You can message people you follow or who follow you. <Link to={`/profile/${data.partner.username}`} className="font-semibold text-brand">Follow {name}</Link>
        </p>
      ) : (
        <form
          className="flex items-end gap-2 border-t border-line p-2.5 sm:p-3"
          onSubmit={(e) => {
            e.preventDefault()
            sendText()
          }}
        >
          <button
            type="button"
            onClick={() => setPicking(true)}
            disabled={!data}
            aria-label="Send a title"
            title="Send a title"
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-brand disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path strokeLinecap="round" d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4" />
            </svg>
          </button>
          <label htmlFor="chat-input" className="sr-only">Message {name}</label>
          <textarea
            id="chat-input"
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                sendText()
              }
            }}
            placeholder={`Message ${name}`}
            className="min-h-10 min-w-0 flex-1 resize-none rounded-[1.25rem] border border-line-strong bg-raised px-4 py-2 text-[15px] leading-snug text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand transition-opacity hover:bg-brand-hover disabled:opacity-40"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h13M13 6l6 6-6 6" />
            </svg>
          </button>
        </form>
      )}

      {picking && (
        <Dialog onClose={() => setPicking(false)} title={`Send ${name} a title`}>
          <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <p className="min-w-0 truncate font-display text-2xl font-extrabold">Send {name} a title</p>
            <CloseButton onClick={() => setPicking(false)} />
          </div>
          <div className="p-5">
            <MovieSearch
              showRecents
              onSelect={(result) => {
                setPicking(false)
                const note = draft.trim()
                setDraft('')
                void ensureMovieInDb(result, null, false)
                  .then((movieId) =>
                    send(
                      { movie_id: movieId, ...(note ? { body: note } : {}) },
                      { body: note || null, movie: { ...result, id: movieId } as Message['movie'] },
                    ),
                  )
                  .catch((err) => toast(errorMessage(err, 'That title couldn’t be sent.'), { tone: 'error' }))
              }}
            />
            <p className="mt-3 text-xs text-ink-muted">Anything typed in the message box goes along as a note.</p>
          </div>
        </Dialog>
      )}
    </>
  )
}
