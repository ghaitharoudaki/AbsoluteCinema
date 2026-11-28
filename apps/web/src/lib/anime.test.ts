import { test } from 'node:test'
import assert from 'node:assert/strict'
import { absoluteNumber, pickAnimeMatch, earlierUnwatched } from './anime.ts'

const seasons = [
  { season_number: 0, episode_count: 4 },
  { season_number: 1, episode_count: 366 },
  { season_number: 2, episode_count: 50 },
]

test('absolute numbering runs across seasons and skips specials', () => {
  assert.equal(absoluteNumber(seasons, 1, 1), 1)
  assert.equal(absoluteNumber(seasons, 1, 356), 356)
  assert.equal(absoluteNumber(seasons, 2, 1), 367)
  assert.equal(absoluteNumber(seasons, 0, 2), null)
})

test('pickAnimeMatch prefers the TV entry whose episode count and year fit', () => {
  const results = [
    { mal_id: 1, title: 'Bleach Movie', type: 'Movie', episodes: 1, year: 2006 },
    { mal_id: 269, title: 'Bleach', type: 'TV', episodes: 366, year: 2004 },
    { mal_id: 41467, title: 'Bleach: Sennen Kessen-hen', type: 'TV', episodes: 13, year: 2022 },
  ]
  assert.equal(pickAnimeMatch(results, { firstSeasonEpisodes: 366, totalEpisodes: 416, year: 2004 })?.mal_id, 269)
  assert.equal(pickAnimeMatch([], { firstSeasonEpisodes: 12, totalEpisodes: 12, year: 2020 }), null)
})

test('earlierUnwatched lists aired episodes before the one ticked, across seasons', () => {
  const small = [
    { season_number: 1, episode_count: 3 },
    { season_number: 2, episode_count: 3 },
  ]
  const watched = new Set(['1:2'])
  const refs = earlierUnwatched(small, watched, 2, 2)
  assert.deepEqual(refs.map((r) => `${r.season}:${r.episode}`), ['1:1', '1:3', '2:1'])
  assert.deepEqual(earlierUnwatched(small, new Set(['1:1', '1:2', '1:3', '2:1']), 2, 2), [])
})
