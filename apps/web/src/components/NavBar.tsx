import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { useTheme } from '../lib/ThemeContext'
import { useMe } from '../lib/MeContext'
import { useLogFlow } from '../lib/LogFlow'
import Avatar from './Avatar'
import NotificationBell from './NotificationBell'
import MessagesButton from './MessagesButton'

const navLink = ({ isActive }: { isActive: boolean }) =>
  `relative rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
    isActive ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink'
  }`

export const CREATOR_GITHUB = 'https://github.com/ghaitharoudaki'

export function GitHubIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 00-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 015.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0012 .5z" />
    </svg>
  )
}

const iconButton =
  'flex h-10 w-10 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-raised hover:text-ink md:h-9 md:w-9'

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
)

/**
 * One account menu for every screen size. Desktop opens it from your avatar, phones from "⋯".
 * Keeps the header to the essentials: pages, search, log, notifications, you.
 */
function AccountMenu() {
  const { user, signOut } = useAuth()
  const { me } = useMe()
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const name = me?.display_name || me?.username || user?.email || '?'

  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    if (!open) return
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onMenuKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }

  const item = 'flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-ink hover:bg-raised focus-visible:bg-raised focus-visible:outline-none'
  const close = () => setOpen(false)
  const MenuLink = ({ to, children }: { to: string; children: ReactNode }) => (
    <Link role="menuitem" to={to} onClick={close} className={item}>{children}</Link>
  )

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className={`${iconButton} md:h-10 md:w-10 md:rounded-full md:p-0.5 md:ring-2 ${open ? 'md:ring-brand' : 'md:ring-line md:hover:ring-brand/60'}`}
      >
        <span className="hidden md:block">
          <Avatar url={me?.avatar_url} name={name} />
        </span>
        <svg viewBox="0 0 24 24" className="h-5 w-5 md:hidden" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="Account" onKeyDown={onMenuKey} className="toast-in absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-line bg-surface py-1 shadow-dialog">
          {me && (
            <Link role="menuitem" to={`/profile/${me.username}`} onClick={close} className={`${item} border-b border-line py-3`}>
              <Avatar url={me.avatar_url} name={name} className="h-9 w-9 text-sm" />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{name}</span>
                <span className="block truncate text-xs text-ink-muted">View your profile</span>
              </span>
            </Link>
          )}
          <MenuLink to="/wrapped"><Icon d="M4 19V9m6 10V5m6 14v-7m4 7H2" />Your {new Date().getFullYear()} wrapped</MenuLink>
          <MenuLink to="/quick-rate"><Icon d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z" />Quick rate</MenuLink>
          <MenuLink to="/movie-night"><Icon d="M4 6h16v10H4zM8 20h8M12 16v4" />Movie night</MenuLink>
          <MenuLink to="/import"><Icon d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" />Import history</MenuLink>
          <div className="my-1 border-t border-line" />
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              toggle()
              close()
            }}
            className={item}
          >
            <Icon d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7l1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2l-1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z' : 'M21 12.8A8.5 8.5 0 1111.2 3 6.5 6.5 0 0021 12.8z'} />
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <a role="menuitem" href={CREATOR_GITHUB} target="_blank" rel="noopener noreferrer" onClick={close} className={item}>
            <GitHubIcon className="h-5 w-5 shrink-0" />
            Support the creator
          </a>
          <MenuLink to="/privacy"><Icon d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />Privacy and cookies</MenuLink>
          <div className="my-1 border-t border-line" />
          <button
            role="menuitem"
            type="button"
            onClick={() => void signOut().then(() => navigate('/login', { replace: true }))}
            className={`${item} text-danger`}
          >
            <Icon d="M15 17l5-5-5-5M20 12H9M12 21H5a2 2 0 01-2-2V5a2 2 0 012-2h7" />
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export default function NavBar() {
  const { openSearch } = useLogFlow()

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center gap-1.5 px-4 py-2.5 sm:gap-2 sm:px-6 sm:py-3">
        <Link to="/" aria-label="AbsoluteCinema home" className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg">
          <img src="/favicon.svg" alt="" width={36} height={36} className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
          <span className="truncate font-display text-xl font-black uppercase leading-none sm:text-2xl" aria-hidden="true">
            Absolute<span className="text-brand">Cinema</span>
          </span>
        </Link>

        <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label="Main">
          <NavLink to="/" end className={navLink}>Home</NavLink>
          <NavLink to="/discover" className={navLink}>Discover</NavLink>
          <NavLink to="/library" className={navLink}>Library</NavLink>
          <NavLink to="/people" className={navLink}>People</NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={openSearch}
            aria-keyshortcuts="/"
            className="hidden w-56 items-center gap-2.5 rounded-full border border-line bg-raised/60 py-2 pl-3.5 pr-2 text-sm text-ink-muted transition-colors hover:border-ink-muted hover:text-ink xl:flex"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
            <span className="flex-1 text-left">Search titles</span>
            <kbd className="rounded-md border border-line bg-surface px-1.5 font-body text-xs font-semibold">/</kbd>
          </button>
          <button type="button" onClick={openSearch} aria-label="Search titles" className={`${iconButton} xl:hidden`}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
            </svg>
          </button>

          <button
            type="button"
            onClick={openSearch}
            className="hidden items-center gap-2 rounded-full bg-brand px-4 py-2 text-sm font-bold text-on-brand transition-colors hover:bg-brand-hover md:flex"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
              <path strokeLinecap="round" d="M12 5v14M5 12h14" />
            </svg>
            Log a film
          </button>

          <span className="mx-1 hidden h-6 w-px bg-line md:block" aria-hidden="true" />
          <MessagesButton className={iconButton} />
          <NotificationBell className={iconButton} />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}
