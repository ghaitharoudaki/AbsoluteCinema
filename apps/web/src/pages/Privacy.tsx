import { Link } from 'react-router-dom'
import { usePageTitle } from '../lib/usePageTitle'
import { CREATOR_GITHUB } from '../components/NavBar'

const UPDATED = '28 November 2026'

/** Plain-language privacy and cookie notice. Public: readable before signing in. */
export default function Privacy() {
  usePageTitle('Privacy and cookies')
  const h2 = 'mt-10 font-display text-2xl font-extrabold'
  const p = 'mt-3 leading-relaxed text-ink-muted'
  const li = 'leading-relaxed text-ink-muted'

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2 rounded-lg" aria-label="AbsoluteCinema home">
            <img src="/favicon.svg" alt="" width={32} height={32} className="h-8 w-8" />
            <span className="font-display text-xl font-black uppercase leading-none" aria-hidden="true">
              Absolute<span className="text-brand">Cinema</span>
            </span>
          </Link>
        </div>
      </header>

      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-[clamp(2.5rem,7vw,4rem)] font-black uppercase leading-[0.9]">Privacy and cookies</h1>
        <p className="mt-3 text-sm text-ink-muted">Last updated {UPDATED}</p>
        <p className={p}>
          AbsoluteCinema is a small movie log for a group of friends. It has no ads, no analytics and no tracking. This page lists everything it stores
          and why.
        </p>

        <h2 className={h2}>Cookies</h2>
        <p className={p}>
          We use one kind of cookie: the <strong className="text-ink">sign-in session</strong> set when you sign in with Google. It is encrypted, only works on this
          site, and is needed for the site to know it’s you. Because it is strictly necessary, it doesn’t need a consent banner. There are no advertising,
          analytics or social media cookies.
        </p>

        <h2 className={h2}>What we store about you</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li className={li}><strong className="text-ink">From your Google account:</strong> your name and email address, used to create your account and recognise you when you sign in. We never see your password.</li>
          <li className={li}><strong className="text-ink">Your profile:</strong> username, display name, bio, profile photo (if you upload one, shrunk to 512 px) and whether your profile is public or private.</li>
          <li className={li}><strong className="text-ink">What you log:</strong> ratings, notes, watch dates, how far you got in a series, private logs, episodes ticked off, watchlist, custom lists, Top 5, tier list order and titles you hid from your picks.</li>
          <li className={li}><strong className="text-ink">Social:</strong> who you follow, the likes and replies you leave on ratings, and your messages with friends (text and the titles you send). Only you and the person you’re chatting with can read them.</li>
        </ul>

        <h2 className={h2}>Stored only in your browser</h2>
        <p className={p}>
          Your light or dark theme, the titles you recently opened from search and the titles you skipped in Quick rate are kept in your browser’s local storage on that device. They never leave it,
          and clearing your browser data removes them.
        </p>

        <h2 className={h2}>Who can see what</h2>
        <p className={p}>
          Your ratings are shown only to people you follow. People signed in to AbsoluteCinema can see public profiles; a private profile shows its lists and Top 5 only to people you follow,
          and a log marked “Only me” is never shown to anyone else. Your email address is never shown to other members.
        </p>

        <h2 className={h2}>Services we rely on</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li className={li}><strong className="text-ink">Google</strong> handles sign-in.</li>
          <li className={li}><strong className="text-ink">Vercel</strong> hosts the site and keeps short-lived request logs.</li>
          <li className={li}><strong className="text-ink">Neon</strong> stores the database.</li>
          <li className={li}><strong className="text-ink">TMDB</strong> provides film and series details; posters load from its image servers, which see your IP address like any website you visit.</li>
          <li className={li}><strong className="text-ink">Google Fonts</strong> serves the typefaces, which likewise sees your IP address.</li>
        </ul>
        <p className={p}>We don’t sell or share your data with anyone else.</p>

        <h2 className={h2}>Your choices</h2>
        <p className={p}>
          You can edit or delete any rating, remove your profile photo, make your profile, any list or any log private, and sign out at any time. Under
          Edit profile, “Your data” lets you download everything as a file or delete your account and all of it for good. Questions? Reach the creator on{' '}
          <a href={CREATOR_GITHUB} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline-offset-2 hover:underline">
            GitHub
          </a>
          .
        </p>

        <p className="mt-12">
          <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:bg-brand-hover">
            Back to AbsoluteCinema
          </Link>
        </p>
      </article>
    </div>
  )
}
