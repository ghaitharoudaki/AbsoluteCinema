import { timingSafeEqual } from 'node:crypto'

/** Cookie the sign-in page sets with the code someone typed, read on Google's callback. */
export const INVITE_COOKIE = 'ac_invite'

const normalize = (code: string) => code.trim().toLowerCase()

/** Constant-time, case-insensitive comparison of a typed code with the configured one. */
export function inviteCodeMatches(provided: string | null | undefined, configured: string | null | undefined): boolean {
  if (!provided || !configured) return false
  const a = Buffer.from(normalize(provided))
  const b = Buffer.from(normalize(configured))
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Who may sign in:
 * - anyone who already has a profile (existing members are never asked for a code),
 * - anyone at all while no INVITE_CODE is configured (the check is off),
 * - a new account only with the right code.
 */
export function inviteAllows({
  hasProfile,
  configured,
  provided,
}: {
  hasProfile: boolean
  configured: string | null | undefined
  provided: string | null | undefined
}): boolean {
  if (hasProfile) return true
  if (!configured || !configured.trim()) return true
  return inviteCodeMatches(provided, configured)
}

/** Reads one cookie from a Cookie header. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim())
      } catch {
        return null
      }
    }
  }
  return null
}
