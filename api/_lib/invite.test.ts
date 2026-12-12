import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inviteAllows, inviteCodeMatches, readCookie } from './invite.ts'

test('existing members get in without a code, even when a code is set', () => {
  assert.equal(inviteAllows({ hasProfile: true, configured: 'popcorn', provided: null }), true)
  assert.equal(inviteAllows({ hasProfile: true, configured: 'popcorn', provided: 'wrong' }), true)
})

test('with no code configured, the check is off', () => {
  assert.equal(inviteAllows({ hasProfile: false, configured: undefined, provided: null }), true)
  assert.equal(inviteAllows({ hasProfile: false, configured: '   ', provided: null }), true)
})

test('a new account needs the right code once one is set', () => {
  assert.equal(inviteAllows({ hasProfile: false, configured: 'popcorn', provided: null }), false)
  assert.equal(inviteAllows({ hasProfile: false, configured: 'popcorn', provided: 'popcorm' }), false)
  assert.equal(inviteAllows({ hasProfile: false, configured: 'popcorn', provided: ' PopCorn ' }), true)
})

test('code comparison handles different lengths and empty values', () => {
  assert.equal(inviteCodeMatches('pop', 'popcorn'), false)
  assert.equal(inviteCodeMatches('', 'popcorn'), false)
  assert.equal(inviteCodeMatches('popcorn', ''), false)
})

test('readCookie finds one cookie among several and decodes it', () => {
  assert.equal(readCookie('a=1; ac_invite=movie%20night; b=2', 'ac_invite'), 'movie night')
  assert.equal(readCookie('a=1', 'ac_invite'), null)
  assert.equal(readCookie(null, 'ac_invite'), null)
})
