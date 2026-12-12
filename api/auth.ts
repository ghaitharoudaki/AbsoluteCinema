import { Auth } from '@auth/core'
import { makeAuthConfig } from './_lib/auth.js'
import { INVITE_COOKIE, readCookie } from './_lib/invite.js'

// All /api/auth/* paths are rewritten here (vercel.json); Auth.js routes on the
// original URL: /signin/google, /callback/google, /session, /csrf, /signout.
const handler = async (request: Request) => {
  const inviteCode = readCookie(request.headers.get('cookie'), INVITE_COOKIE)
  const response = await Auth(request, makeAuthConfig(inviteCode))
  // The invite code is only needed once, on Google's callback. Clear it afterwards either way.
  if (inviteCode && new URL(request.url).pathname.includes('/callback/')) {
    const cleared = new Response(response.body, response)
    cleared.headers.append('Set-Cookie', `${INVITE_COOKIE}=; Path=/api/auth; Max-Age=0; SameSite=Lax; Secure`)
    return cleared
  }
  return response
}

export const GET = handler
export const POST = handler
