import { Link, useLocation } from 'react-router-dom'
import { usePageTitle } from '../lib/usePageTitle'

/** Shown for any address the app doesn't know. */
export default function NotFound() {
  usePageTitle('Page not found')
  const { pathname } = useLocation()
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <p className="ticket text-3xl" aria-hidden="true">404</p>
      <h1 className="mt-6 font-display text-[clamp(2.5rem,7vw,4rem)] font-black uppercase leading-[0.9]">This reel is missing</h1>
      <p className="mt-4 text-ink-muted">
        There’s nothing at <span className="break-all font-semibold text-ink">{pathname}</span>. The link may be old, or the page was moved.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:bg-brand-hover">
          Go to home
        </Link>
        <Link to="/discover" className="inline-flex min-h-11 items-center rounded-full border border-line px-5 py-2.5 text-sm font-semibold hover:border-ink-muted">
          Browse Discover
        </Link>
      </div>
    </div>
  )
}
