import { useId, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { signInWithGoogle } from '../lib/api'

const SAMPLE_LOGS = [
  { who: 'Sam', title: 'Past Lives', score: '9.0', note: 'Quietly wrecked me.' },
  { who: 'Noor', title: 'Dune: Part Two', score: '8.5', note: 'See it on the biggest screen.' },
  { who: 'Leo', title: 'The Room', score: '2.0', note: 'Perfect for group night, though.' },
]

export default function Login() {
  const { user, loading } = useAuth()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Auth.js sends people back here with ?error=... when Google sign-in fails.
  // error=invite means a new Google account tried to join without a valid invite code.
  const authError = new URLSearchParams(window.location.search).get('error')
  const inviteRejected = authError === 'invite'
  const [inviteOpen, setInviteOpen] = useState(inviteRejected)
  const [inviteCode, setInviteCode] = useState('')
  const inviteId = useId()

  const handleGoogleLogin = async () => {
    setPending(true)
    setError(null)
    // The server reads this on Google's callback, only when a new account is created,
    // then clears it. Existing members never need it.
    const code = inviteOpen ? inviteCode.trim() : ''
    document.cookie = code
      ? `ac_invite=${encodeURIComponent(code)}; Path=/api/auth; Max-Age=600; SameSite=Lax; Secure`
      : 'ac_invite=; Path=/api/auth; Max-Age=0; SameSite=Lax; Secure'
    try {
      await signInWithGoogle('/')
    } catch {
      setError("Google sign-in didn't start. Check your connection and try again.")
      setPending(false)
    }
  }

  if (!loading && user) return <Navigate to="/" replace />

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Phones and tablets: start at the top instead of centring, which left a dead gap above the card */}
      <div className="mx-auto grid min-h-screen max-w-6xl items-start gap-10 px-6 pb-12 pt-16 lg:grid-cols-[1.25fr_1fr] lg:content-center lg:items-center lg:gap-x-20 lg:gap-y-10 lg:py-12">
        <section className="lg:self-end">
          <h1 className="font-display text-[clamp(4rem,13vw,9.5rem)] font-black uppercase leading-[0.82]">
            Absolute
            <br />
            <span className="text-brand">Cinema</span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-ink-muted">
            A movie log for you and your friends. Rate what you watch, see what the group thinks, and keep a watchlist for the next movie night.
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-8 sm:p-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:shadow-dialog" aria-labelledby="signin-title">
          <h2 id="signin-title" className="font-display text-4xl font-extrabold uppercase">
            Sign in
          </h2>
          <p className="mt-3 text-ink-muted">Use your Google account. Members can see the ratings you share with Everyone. Choose Only me on a log to keep it to yourself. <Link to="/privacy" className="font-semibold text-brand underline-offset-2 hover:underline">What we store</Link></p>

          {inviteOpen ? (
            <div className="mt-6">
              <label htmlFor={inviteId} className="block text-sm font-semibold">
                Invite code
              </label>
              <input
                id={inviteId}
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus={inviteRejected}
                aria-describedby={`${inviteId}-hint`}
                className="mt-1.5 h-12 w-full rounded-xl border border-line-strong bg-raised px-4 text-base text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                placeholder="From a friend in the group"
              />
              <p id={`${inviteId}-hint`} className="mt-1.5 text-xs text-ink-muted">
                Only needed the first time. Already a member? Leave it empty.
              </p>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => void handleGoogleLogin()}
            disabled={pending}
            className={`${inviteOpen ? 'mt-4' : 'mt-6'} flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-brand px-6 py-3 font-bold text-on-brand transition-colors hover:bg-brand-hover disabled:cursor-wait disabled:opacity-70`}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
              <path fill="currentColor" d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.57-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.34 0 8.88-3.75 8.88-9.04 0-.6-.07-1.07-.15-1.53z" />
            </svg>
            {pending ? 'Opening Google…' : 'Continue with Google'}
          </button>

          {!inviteOpen && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="mt-3 min-h-11 w-full text-sm font-semibold text-brand underline-offset-4 hover:underline"
            >
              New here? Enter your invite code
            </button>
          )}

          <p role="alert" className="mt-4 min-h-[1.25rem] text-sm text-danger">
            {error ??
              (inviteRejected
                ? 'That Google account isn’t a member yet. Enter the invite code a friend gave you, then continue with Google.'
                : authError
                  ? 'Google sign-in was cancelled or failed. Try again.'
                  : null)}
          </p>
        </section>

        {/* After the sign-in card on phones, so the main action is on the first screen */}
        <ul className="max-w-md space-y-2 lg:col-start-1 lg:row-start-2 lg:self-start" aria-label="Example activity">
          {SAMPLE_LOGS.map((log, i) => (
            <li key={log.title} className={`items-center gap-4 rounded-xl border border-line bg-surface px-4 py-3 ${i < 2 ? 'flex' : 'hidden sm:flex'}`}>
              <span className="ticket text-lg">{log.score}</span>
              <p className="min-w-0 text-sm">
                <span className="font-semibold">{log.who}</span> rated <span className="font-semibold">{log.title}</span>
                <span className="block truncate text-ink-muted">{log.note}</span>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
