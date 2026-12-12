import { db, pgErrorCode } from './_lib/db.js'
import { getSessionUser, type SessionUser } from './_lib/auth.js'
import { computeBadges } from './_lib/badges.js'
import { parseAvatarDataUrl } from './_lib/avatar.js'
import { mulberry32, rankCandidates, samplePicks, sampleSeeds, type Seed, type TmdbItem } from './_lib/recommend.js'
import { AWARD_MOVIE_IDS, AWARD_TV_IDS } from './_lib/awards.js'

/*
 * Data API for the web app. Every /api/app/* path is rewritten here (vercel.json)
 * so all database routes share one serverless function.
 *
 * Supabase enforced access with row-level security; here every handler gets the
 * signed-in user from the Auth.js session and scopes writes to `user.id`:
 *   - anyone signed in may read profiles, movies, ratings, follows, Top 5s,
 *     watchlists, reactions and comments (same as the old SELECT policies)
 *   - only the owner may change their ratings, Top 5, watchlist, reactions,
 *     follows, profile and recommendation feedback
 *   - a comment may be deleted by its author or by the owner of the rating
 */

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}

interface Ctx {
  user: SessionUser
  url: URL
  params: string[]
  body: Record<string, unknown>
}

type Handler = (ctx: Ctx) => Promise<unknown>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new HttpError(400, `${field} must be an id`)
  return value
}

function int(value: unknown, field: string): number {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isInteger(n)) throw new HttpError(400, `${field} must be a whole number`)
  return n
}

function optInt(value: unknown, field: string): number | null {
  return value === null || value === undefined || value === '' ? null : int(value, field)
}

function optText(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be text`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new HttpError(400, `${field} must be ${max} characters or fewer`)
  return trimmed || null
}

function optDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, `${field} must be a YYYY-MM-DD date`)
  return value
}

const movieJson = `json_build_object(
  'id', m.id, 'tmdb_id', m.tmdb_id, 'title', m.title, 'poster_path', m.poster_path,
  'release_year', COALESCE(m.release_year, m.year), 'media_type', COALESCE(m.media_type, 'movie'))`

/**
 * SQL test: may the viewer (placeholder `viewer`, e.g. '$1') see what profile alias `p` shares?
 * Yes for their own profile, any public profile, or a private one whose owner follows the viewer.
 */
const canSeeProfile = (p: string, viewer: string) =>
  `(${p}.id = ${viewer} OR NOT ${p}.is_private OR EXISTS (SELECT 1 FROM follows vf WHERE vf.follower_id = ${p}.id AND vf.following_id = ${viewer}))`

/**
 * A rating `r` is visible: it's yours, or it's not a private log and its author follows the viewer.
 * Logs are shared only with the people you follow, whether your profile is public or private.
 * (`_p`, the author's profile alias, is kept so every caller reads the same.)
 */
const canSeeRating = (r: string, _p: string, viewer: string) =>
  `(${r}.user_id = ${viewer} OR (NOT ${r}.is_private AND EXISTS (SELECT 1 FROM follows lf WHERE lf.follower_id = ${r}.user_id AND lf.following_id = ${viewer})))`

/* ---------------------------------------------------------------- reads */

const me: Handler = async ({ user }) => {
  const sql = db()
  const [rows, counts] = await sql.transaction(
    [
      sql`SELECT id, username, display_name, avatar_url, bio, is_private FROM profiles WHERE id = ${user.id}`,
      // For Home's "Get set up" card: has this person logged anything or followed anyone yet?
      sql`SELECT (SELECT COUNT(*)::int FROM ratings WHERE user_id = ${user.id}) AS ratings,
                 (SELECT COUNT(*)::int FROM follows WHERE follower_id = ${user.id}) AS following`,
    ],
    { readOnly: true },
  )
  if (!rows[0]) throw new HttpError(404, 'Profile not found')
  return { profile: rows[0], email: user.email, stats: counts[0] }
}

async function socialFor(ratingIds: string[]) {
  if (ratingIds.length === 0) return { reactions: [], comments: [] }
  const sql = db()
  const [reactions, comments] = await sql.transaction(
    [
      sql`SELECT rating_id, user_id, reaction FROM reactions WHERE rating_id = ANY(${ratingIds}::uuid[])`,
      sql.query(
        `SELECT c.id, c.rating_id, c.user_id, c.content, json_build_object('username', p.username) AS profile
         FROM comments c JOIN profiles p ON p.id = c.user_id
         WHERE c.rating_id = ANY($1::uuid[])
         ORDER BY c.created_at`,
        [ratingIds],
      ),
    ],
    { readOnly: true },
  )
  return { reactions, comments }
}

const home: Handler = async ({ user }) => {
  const sql = db()
  const visible = canSeeRating('r', 'p', '$1')
  const scored = `SELECT m.id, m.tmdb_id, m.title, COALESCE(m.release_year, m.year) AS release_year, m.poster_path,
      COALESCE(m.media_type, 'movie') AS media_type,
      ROUND(AVG(r.rating), 1)::float8 AS avg_score, COUNT(r.id)::int AS rating_count
    FROM movies m JOIN ratings r ON r.movie_id = m.id JOIN profiles p ON p.id = r.user_id
    WHERE ${visible}
    GROUP BY m.id
    ORDER BY AVG(r.rating) DESC, COUNT(r.id) DESC, m.title`
  const [featuredRow, recentRatings, myRated] = await sql.transaction(
    [
      sql.query(`${scored} LIMIT 8`, [user.id]),
      sql.query(
        `SELECT r.id, r.movie_id, r.user_id, r.rating::float8 AS rating, r.description, r.created_at, r.is_private,
           ${movieJson} AS movie,
           json_build_object('username', p.username, 'avatar_url', p.avatar_url) AS profile
         FROM ratings r
         JOIN movies m ON m.id = r.movie_id
         JOIN profiles p ON p.id = r.user_id
         WHERE ${visible}
         ORDER BY r.created_at DESC
         LIMIT 20`,
        [user.id],
      ),
      sql`SELECT m.tmdb_id FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = ${user.id}`,
    ],
    { readOnly: true },
  )
  const social = await socialFor(recentRatings.map((row) => row.id as string))
  return {
    featured: featuredRow[0] ?? null,
    featuredRow,
    recentRatings,
    myRatedTmdbIds: myRated.map((row) => row.tmdb_id),
    ...social,
  }
}

/**
 * Home feed, 20 at a time. `scope=following` keeps only people you follow; `before` pages back in time.
 * Each row carries your own score for the same title (my_rating) when you've rated it.
 */
const feed: Handler = async ({ user, url }) => {
  const scope = url.searchParams.get('scope') === 'following' ? 'following' : 'all'
  const before = url.searchParams.get('before')
  const beforeTs = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : null
  const rows = await db().query(
    `SELECT r.id, r.movie_id, r.user_id, r.rating::float8 AS rating, r.description, r.created_at, r.is_private,
       ${movieJson} AS movie,
       json_build_object('username', p.username, 'avatar_url', p.avatar_url) AS profile,
       (SELECT mine.rating::float8 FROM ratings mine WHERE mine.user_id = $1 AND mine.movie_id = r.movie_id AND r.user_id <> $1) AS my_rating
     FROM ratings r JOIN movies m ON m.id = r.movie_id JOIN profiles p ON p.id = r.user_id
     WHERE ${canSeeRating('r', 'p', '$1')}
       AND ($2::timestamptz IS NULL OR r.created_at < $2::timestamptz)
       AND ($3 = 'all' OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.following_id = r.user_id))
     ORDER BY r.created_at DESC
     LIMIT 20`,
    [user.id, beforeTs, scope],
  )
  const social = await socialFor(rows.map((row) => row.id as string))
  return { ratings: rows, hasMore: rows.length === 20, ...social }
}

const social: Handler = async ({ user, url }) => {
  const ids = (url.searchParams.get('rating_ids') || '').split(',').filter(Boolean)
  if (ids.length > 100) throw new HttpError(400, 'Too many ratings requested')
  const requested = ids.map((id) => uuid(id, 'rating_ids'))
  const allowed = await db().query(
    `SELECT r.id FROM ratings r JOIN profiles p ON p.id = r.user_id WHERE r.id = ANY($2::uuid[]) AND ${canSeeRating('r', 'p', '$1')}`,
    [user.id, requested],
  )
  return socialFor(allowed.map((row) => row.id as string))
}

const TMDB = 'https://api.themoviedb.org/3'

async function tmdbList(path: string, apiKey: string): Promise<TmdbItem[]> {
  try {
    const sep = path.includes('?') ? '&' : '?'
    const res = await fetch(`${TMDB}${path}${sep}api_key=${apiKey}`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return []
    const data = (await res.json()) as { results?: TmdbItem[] }
    return data.results ?? []
  } catch {
    return []
  }
}

type TrendingItem = TmdbItem & { media_type?: string }

/**
 * Picked for you. `shuffle` picks a different handful of favourites each time, so
 * "Show other picks" brings a genuinely different row. One failed TMDB call never sinks the row.
 */
const recommendations: Handler = async ({ user, url }) => {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) throw new HttpError(503, 'The movie database isn’t connected right now')
  const shuffle = Math.abs(Math.trunc(Number(url.searchParams.get('shuffle')) || 0))
  const sql = db()
  const [rated, top5, seen, dismissed] = await sql.transaction(
    [
      sql`SELECT m.tmdb_id, COALESCE(m.media_type, 'movie') AS media_type, m.title, r.rating::float8 AS weight
          FROM ratings r JOIN movies m ON m.id = r.movie_id
          WHERE r.user_id = ${user.id} AND m.tmdb_id IS NOT NULL
          ORDER BY r.rating DESC, r.created_at DESC LIMIT 40`,
      sql`SELECT m.tmdb_id, COALESCE(m.media_type, 'movie') AS media_type, m.title, 11::float8 AS weight
          FROM top5_items t JOIN movies m ON m.id = t.movie_id
          WHERE t.user_id = ${user.id} AND m.tmdb_id IS NOT NULL`,
      sql`SELECT COALESCE(m.media_type, 'movie') || ':' || m.tmdb_id AS k FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = ${user.id}
          UNION
          SELECT COALESCE(m.media_type, 'movie') || ':' || m.tmdb_id FROM watchlist w JOIN movies m ON m.id = w.movie_id WHERE w.user_id = ${user.id}`,
      sql`SELECT tmdb_id FROM recommendation_feedback WHERE user_id = ${user.id}`,
    ],
    { readOnly: true },
  )

  const exclude = new Set<string>(seen.map((row) => row.k as string))
  dismissed.forEach((row) => {
    exclude.add(`movie:${row.tmdb_id}`)
    exclude.add(`tv:${row.tmdb_id}`)
  })

  // Favourites: what they rated 7 or higher; if that's thin, their best ten whatever the score.
  const liked = rated.filter((row) => row.weight >= 7)
  const pool = [...top5, ...(liked.length >= 3 ? liked : rated.slice(0, 10))] as Seed[]

  if (pool.length === 0) {
    const trending = (await tmdbList('/trending/all/week', apiKey)) as TrendingItem[]
    const picks = trending
      .filter((item) => item.poster_path && (item.media_type === 'movie' || item.media_type === 'tv'))
      .filter((item) => !exclude.has(`${item.media_type}:${item.id}`))
      .slice(0, 24)
      .map((item) => ({
        tmdb_id: item.id,
        media_type: item.media_type as 'movie' | 'tv',
        title: item.title || item.name || 'Untitled',
        poster_path: item.poster_path,
        release_year: (item.release_date || item.first_air_date || '').slice(0, 4) || null,
        because: 'Trending this week',
      }))
    return { picks, cold: true }
  }

  const seeds = sampleSeeds(pool, 6, mulberry32(shuffle * 7919 + 17))
  const lists = await Promise.all(
    seeds.map(async (seed) => {
      let results = await tmdbList(`/${seed.media_type}/${seed.tmdb_id}/recommendations`, apiKey)
      if (results.length === 0) results = await tmdbList(`/${seed.media_type}/${seed.tmdb_id}/similar`, apiKey)
      return { seed, results }
    }),
  )
  // Rank a wider pool, then draw 24 with a bias to the top so each visit's row differs.
  return { picks: samplePicks(rankCandidates(lists, exclude, 60), 24, mulberry32(shuffle * 104729 + 3)), cold: false }
}

/* ------------------------------------------------------- discover lists */

const toPoster = (item: TrendingItem, mediaType: 'movie' | 'tv') => ({
  tmdb_id: item.id,
  media_type: mediaType,
  title: item.title || item.name || 'Untitled',
  poster_path: item.poster_path ?? null,
  release_year: (item.release_date || item.first_air_date || '').slice(0, 4) || null,
})

/** Two pages of a TMDB list, posters only, de-duplicated, 25 titles. */
async function tmdbRow(path: string, mediaType: 'movie' | 'tv', apiKey: string) {
  const sep = path.includes('?') ? '&' : '?'
  const pages = await Promise.all([1, 2].map((page) => tmdbList(`${path}${sep}page=${page}`, apiKey)))
  const seen = new Set<number>()
  return pages
    .flat()
    .filter((item) => item.poster_path && !seen.has(item.id) && seen.add(item.id))
    .slice(0, 25)
    .map((item) => toPoster(item, mediaType))
}

async function tmdbTitles(ids: number[], mediaType: 'movie' | 'tv', apiKey: string) {
  const items = await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await fetch(`${TMDB}/${mediaType}/${id}?api_key=${apiKey}`, { signal: AbortSignal.timeout(6000) })
        return res.ok ? ((await res.json()) as TrendingItem) : null
      } catch {
        return null
      }
    }),
  )
  return items.filter((item): item is TrendingItem => !!item?.poster_path).map((item) => toPoster(item, mediaType))
}

const DISCOVER_ROWS: Record<string, (apiKey: string) => Promise<ReturnType<typeof toPoster>[]>> = {
  'trending-movies': (key) => tmdbRow('/trending/movie/week', 'movie', key),
  'trending-tv': (key) => tmdbRow('/trending/tv/week', 'tv', key),
  // TMDB's own top_rated list is flooded by new titles with a handful of votes; a vote floor keeps real classics.
  'top-movies': (key) => tmdbRow('/discover/movie?sort_by=vote_average.desc&vote_count.gte=10000', 'movie', key),
  'top-tv': (key) => tmdbRow('/discover/tv?sort_by=vote_average.desc&vote_count.gte=3000', 'tv', key),
  'award-movies': (key) => tmdbTitles(AWARD_MOVIE_IDS, 'movie', key),
  'award-tv': (key) => tmdbTitles(AWARD_TV_IDS, 'tv', key),
}

// The same for everyone, so a warm function serves them from memory for a few hours.
const rowCache = new Map<string, { at: number; items: ReturnType<typeof toPoster>[] }>()
const ROW_TTL_MS = 3 * 60 * 60 * 1000

/** Discover rows: trending, top rated and award winners (shared), or "because you watched" (personal). */
const discoverList: Handler = async ({ user, params }) => {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) throw new HttpError(503, 'The movie database isn’t connected right now')
  const list = params[0]

  if (list === 'because') {
    const sql = db()
    const [last, seen] = await sql.transaction(
      [
        sql`SELECT m.tmdb_id, COALESCE(m.media_type, 'movie') AS media_type, m.title
            FROM ratings r JOIN movies m ON m.id = r.movie_id
            WHERE r.user_id = ${user.id} AND m.tmdb_id IS NOT NULL
            ORDER BY r.created_at DESC LIMIT 1`,
        sql`SELECT COALESCE(m.media_type, 'movie') || ':' || m.tmdb_id AS k FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = ${user.id}
            UNION
            SELECT COALESCE(m.media_type, 'movie') || ':' || m.tmdb_id FROM watchlist w JOIN movies m ON m.id = w.movie_id WHERE w.user_id = ${user.id}`,
      ],
      { readOnly: true },
    )
    const seed = last[0]
    if (!seed) return { title: null, items: [] }
    const mediaType = seed.media_type === 'tv' ? 'tv' : 'movie'
    const exclude = new Set(seen.map((row) => row.k as string))
    let items = await tmdbRow(`/${mediaType}/${seed.tmdb_id}/recommendations`, mediaType, apiKey)
    if (items.length === 0) items = await tmdbRow(`/${mediaType}/${seed.tmdb_id}/similar`, mediaType, apiKey)
    return { title: seed.title, items: items.filter((item) => !exclude.has(`${item.media_type}:${item.tmdb_id}`)) }
  }

  const load = DISCOVER_ROWS[list]
  if (!load) throw new HttpError(404, 'Unknown list')
  const cached = rowCache.get(list)
  if (cached && Date.now() - cached.at < ROW_TTL_MS) return { items: cached.items }
  const items = await load(apiKey)
  if (items.length > 0) rowCache.set(list, { at: Date.now(), items })
  return { items }
}

/** Everything computeBadges needs for one profile ($1), in one round trip. "A day" is a UTC day. */
const badgeStatsSql = `
  WITH totals AS (SELECT user_id, movie_hours + series_hours AS hours FROM user_watch_stats)
  SELECT
    COALESCE((SELECT hours FROM totals WHERE user_id = $1), 0)::float8 AS total_hours,
    COALESCE((SELECT MAX(hours) FROM totals), 0)::float8 AS top_hours,
    COALESCE((SELECT MAX(n) FROM (
      SELECT COUNT(*) AS n FROM watched_episodes WHERE user_id = $1
      GROUP BY movie_id, (watched_at AT TIME ZONE 'UTC')::date) d), 0)::int AS max_episodes_in_day,
    (SELECT COUNT(*) FROM (
      SELECT e.movie_id FROM watched_episodes e JOIN movies m ON m.id = e.movie_id
      WHERE e.user_id = $1 AND e.season_number > 0
      GROUP BY e.movie_id, m.number_of_episodes
      HAVING m.number_of_episodes > 0 AND COUNT(*) >= m.number_of_episodes) c)::int AS completed_series,
    (SELECT COUNT(*) FROM ratings WHERE user_id = $1)::int AS rating_count,
    (SELECT AVG(rating) FROM ratings WHERE user_id = $1)::float8 AS avg_rating,
    (SELECT COUNT(DISTINCT g.name) FROM ratings r JOIN movies m ON m.id = r.movie_id
       CROSS JOIN LATERAL unnest(m.genres) AS g(name) WHERE r.user_id = $1)::int AS genre_count,
    (SELECT COUNT(DISTINCT COALESCE(m.release_year, m.year) / 10) FROM ratings r JOIN movies m ON m.id = r.movie_id
       WHERE r.user_id = $1 AND COALESCE(m.media_type, 'movie') = 'movie'
         AND COALESCE(m.release_year, m.year) IS NOT NULL)::int AS decade_count,
    (SELECT COUNT(*) FROM ratings WHERE user_id = $1 AND description IS NOT NULL
       AND description NOT LIKE 'Imported from %')::int AS notes_count,
    (SELECT COUNT(*) FROM watched_episodes WHERE user_id = $1
       AND watched_at >= date_trunc('month', NOW()))::int AS episodes_this_month`

const profileByUsername: Handler = async ({ user, params }) => {
  const username = decodeURIComponent(params[0] || '')
  const sql = db()
  const found = await sql`
    SELECT id, username, display_name, avatar_url, bio, is_private,
      EXISTS (SELECT 1 FROM follows WHERE follower_id = profiles.id AND following_id = ${user.id}) AS follows_you
    FROM profiles WHERE username = ${username}`
  const row = found[0]
  if (!row) throw new HttpError(404, 'Profile not found')
  const { follows_you: followsYou, ...profile } = row
  const id = profile.id as string
  const own = id === user.id

  // Private profile the viewer can't see: name, photo, bio and counts only.
  if (!own && profile.is_private && !followsYou) {
    const [followers, following, followCheck] = await sql.transaction(
      [
        sql`SELECT COUNT(*)::int AS n FROM follows WHERE following_id = ${id}`,
        sql`SELECT COUNT(*)::int AS n FROM follows WHERE follower_id = ${id}`,
        sql`SELECT 1 FROM follows WHERE follower_id = ${user.id} AND following_id = ${id}`,
      ],
      { readOnly: true },
    )
    return {
      locked: true,
      profile,
      badges: [],
      episodesThisMonth: 0,
      top5: [],
      ratings: [],
      watchlist: [],
      stats: { movie_hours: 0, series_hours: 0, movie_count: 0, series_count: 0, episode_count: 0 },
      favoriteGenre: null,
      followers: followers[0].n,
      following: following[0].n,
      isFollowing: followCheck.length > 0,
      followsYou,
    }
  }

  const [top5, ratings, watchlist, stats, genre, followers, following, followCheck, badgeRow, followBack, match] = await sql.transaction(
    [
      sql`SELECT t.rank, t.movie_id, m.tmdb_id, COALESCE(m.media_type, 'movie') AS media_type, m.title, m.poster_path,
            COALESCE(m.release_year, m.year) AS release_year
          FROM top5_items t JOIN movies m ON m.id = t.movie_id
          WHERE t.user_id = ${id} ORDER BY t.rank`,
      sql.query(
        `SELECT r.id, r.rating::float8 AS rating, r.description, to_char(r.watched_date, 'YYYY-MM-DD') AS watched_date,
           COALESCE(r.date_type, 'unknown') AS date_type, r.is_private, r.tier_override, r.tier_rank, r.series_status, ${movieJson} AS movie
         FROM ratings r JOIN movies m ON m.id = r.movie_id
         WHERE r.user_id = $1 AND ($2 OR (NOT r.is_private AND $3)) ORDER BY r.created_at DESC`,
        // Someone else's logs show only if they follow you (see canSeeRating).
        [id, own, Boolean(followsYou)],
      ),
      sql.query(
        `SELECT ${movieJson} AS movie FROM watchlist w JOIN movies m ON m.id = w.movie_id
         WHERE w.user_id = $1 ORDER BY w.created_at DESC`,
        [id],
      ),
      sql`SELECT movie_hours::float8, series_hours::float8, movie_count, series_count, episode_count FROM user_watch_stats WHERE user_id = ${id}`,
      sql`SELECT get_favorite_genre(${id}::uuid) AS genre`,
      sql`SELECT COUNT(*)::int AS n FROM follows WHERE following_id = ${id}`,
      sql`SELECT COUNT(*)::int AS n FROM follows WHERE follower_id = ${id}`,
      sql`SELECT 1 FROM follows WHERE follower_id = ${user.id} AND following_id = ${id}`,
      sql.query(badgeStatsSql, [id]),
      // Followers this profile hasn't followed back (shown to the owner as a nudge).
      sql`SELECT COUNT(*)::int AS n FROM follows f
          WHERE f.following_id = ${id}
            AND NOT EXISTS (SELECT 1 FROM follows b WHERE b.follower_id = ${id} AND b.following_id = f.follower_id)`,
      // Taste match: how close your scores are on titles you both rated (their private logs excluded).
      sql`SELECT COUNT(*)::int AS n, AVG(ABS(a.rating - b.rating))::float8 AS diff
          FROM ratings a JOIN ratings b ON a.movie_id = b.movie_id
          WHERE a.user_id = ${user.id} AND b.user_id = ${id} AND NOT b.is_private`,
    ],
    { readOnly: true },
  )

  const b = badgeRow[0]
  const badges = computeBadges({
    totalHours: b.total_hours,
    topHours: b.top_hours,
    maxEpisodesInDay: b.max_episodes_in_day,
    completedSeries: b.completed_series,
    ratingCount: b.rating_count,
    avgRating: b.avg_rating,
    genreCount: b.genre_count,
    decadeCount: b.decade_count,
    notesCount: b.notes_count,
    followers: followers[0].n,
  })

  return {
    badges,
    episodesThisMonth: b.episodes_this_month,
    profile,
    top5,
    ratings,
    watchlist: watchlist.map((row) => row.movie),
    stats: stats[0] ?? { movie_hours: 0, series_hours: 0, movie_count: 0, series_count: 0, episode_count: 0 },
    favoriteGenre: genre[0]?.genre ?? null,
    followers: followers[0].n,
    following: following[0].n,
    isFollowing: followCheck.length > 0,
    followsYou,
    toFollowBack: own ? followBack[0].n : 0,
    // Taste match compares your scores with their logs, so it follows the same rule.
    tasteMatch:
      !own && followsYou && match[0].n >= 3 ? { percent: Math.max(0, Math.min(100, Math.round(100 - match[0].diff * 10))), common: match[0].n } : null,
    locked: false,
  }
}

/** Where a TMDB title stands for the signed-in user: their rating (if any) and watchlist state. */
const titleStatus: Handler = async ({ user, params, url }) => {
  const tmdbId = int(params[0], 'tmdb id')
  const mediaType = url.searchParams.get('media_type') === 'tv' ? 'tv' : 'movie'
  const rows = await db()`
    SELECT m.id AS movie_id,
      (SELECT json_build_object('id', r.id, 'rating', r.rating::float8, 'description', r.description,
                'watched_date', to_char(r.watched_date, 'YYYY-MM-DD'), 'date_type', COALESCE(r.date_type, 'unknown'),
                'is_private', r.is_private, 'series_status', r.series_status)
         FROM ratings r WHERE r.movie_id = m.id AND r.user_id = ${user.id}) AS rating,
      EXISTS (SELECT 1 FROM watchlist w WHERE w.movie_id = m.id AND w.user_id = ${user.id}) AS on_watchlist
    FROM movies m
    WHERE m.tmdb_id = ${tmdbId} AND COALESCE(m.media_type, 'movie') = ${mediaType}`
  const row = rows[0]
  return { movieId: row?.movie_id ?? null, rating: row?.rating ?? null, onWatchlist: row?.on_watchlist ?? false }
}

/** Episodes you've ticked off for one series. */
const watchedEpisodes: Handler = async ({ user, params }) => {
  const rows = await db()`
    SELECT season_number AS season, episode_number AS episode FROM watched_episodes
    WHERE user_id = ${user.id} AND movie_id = ${uuid(params[0], 'series id')}
    ORDER BY season_number, episode_number`
  return { episodes: rows }
}

/** Series you're partway through, most recently watched first. Specials (season 0) don't count. */
const continueWatching: Handler = async ({ user }) => {
  const rows = await db().query(
    `SELECT ${movieJson} AS movie, m.number_of_episodes,
       COUNT(*)::int AS watched_count,
       MAX(e.watched_at) AS last_watched_at
     FROM watched_episodes e JOIN movies m ON m.id = e.movie_id
     WHERE e.user_id = $1 AND e.season_number > 0
       AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.user_id = $1 AND r.movie_id = m.id AND r.series_status = 'dropped')
     GROUP BY m.id
     HAVING m.number_of_episodes IS NULL OR COUNT(*) < m.number_of_episodes
     ORDER BY MAX(e.watched_at) DESC
     LIMIT 12`,
    [user.id],
  )
  return { series: rows }
}

/* --------------------------------------------------------------- writes */

/** Marks episodes watched or unwatched in bulk (one episode, or a whole season). */
const setEpisodes: Handler = async ({ user, body }) => {
  const movieId = uuid(body.movie_id, 'movie_id')
  const list = Array.isArray(body.episodes) ? body.episodes : null
  if (!list || list.length === 0 || list.length > 200) throw new HttpError(400, 'episodes must be a list of 1 to 200 episodes')
  const seasons: number[] = []
  const numbers: number[] = []
  const runtimes: Array<number | null> = []
  for (const item of list as Array<Record<string, unknown>>) {
    const season = int(item?.season, 'season')
    const episode = int(item?.episode, 'episode')
    const runtime = optInt(item?.runtime, 'runtime')
    if (season < 0 || season > 500 || episode < 1 || episode > 5000) throw new HttpError(400, 'Season or episode number is out of range')
    seasons.push(season)
    numbers.push(episode)
    runtimes.push(runtime !== null && runtime >= 1 && runtime <= 600 ? runtime : null)
  }

  const sql = db()
  const series = await sql`SELECT 1 FROM movies WHERE id = ${movieId} AND media_type = 'tv'`
  if (!series.length) throw new HttpError(400, 'Episodes can only be logged for a series')

  if (body.watched === false) {
    await sql`
      DELETE FROM watched_episodes e
      USING unnest(${seasons}::smallint[], ${numbers}::smallint[]) AS x(season, episode)
      WHERE e.user_id = ${user.id} AND e.movie_id = ${movieId}
        AND e.season_number = x.season AND e.episode_number = x.episode`
    return { watched: false }
  }
  await sql`
    INSERT INTO watched_episodes (user_id, movie_id, season_number, episode_number, runtime_minutes)
    SELECT ${user.id}::uuid, ${movieId}::uuid, x.season, x.episode, x.runtime
    FROM unnest(${seasons}::smallint[], ${numbers}::smallint[], ${runtimes}::int[]) AS x(season, episode, runtime)
    ON CONFLICT DO NOTHING`
  return { watched: true }
}

/** Inserts a TMDB title if it's new; fills in missing metadata if it isn't. Returns its id. */
const ensureMovie: Handler = async ({ body }) => {
  const tmdbId = int(body.tmdb_id, 'tmdb_id')
  const title = optText(body.title, 'title', 255)
  if (!title) throw new HttpError(400, 'title is required')
  const mediaType = body.media_type === 'tv' ? 'tv' : 'movie'
  const genres = Array.isArray(body.genres) ? body.genres.filter((g): g is string => typeof g === 'string').slice(0, 20) : null

  const rows = await db()`
    INSERT INTO movies (tmdb_id, title, poster_path, release_year, media_type, runtime_minutes,
                        episode_run_time, number_of_episodes, release_date, genres)
    VALUES (${tmdbId}, ${title}, ${optText(body.poster_path, 'poster_path', 500)}, ${optInt(body.release_year, 'release_year')},
            ${mediaType}, ${optInt(body.runtime_minutes, 'runtime_minutes')}, ${optInt(body.episode_run_time, 'episode_run_time')},
            ${optInt(body.number_of_episodes, 'number_of_episodes')}, ${optDate(body.release_date, 'release_date')}, ${genres})
    ON CONFLICT (tmdb_id) DO UPDATE SET
      poster_path = COALESCE(movies.poster_path, EXCLUDED.poster_path),
      release_year = COALESCE(movies.release_year, EXCLUDED.release_year),
      runtime_minutes = COALESCE(movies.runtime_minutes, EXCLUDED.runtime_minutes),
      episode_run_time = COALESCE(movies.episode_run_time, EXCLUDED.episode_run_time),
      number_of_episodes = COALESCE(movies.number_of_episodes, EXCLUDED.number_of_episodes),
      release_date = COALESCE(movies.release_date, EXCLUDED.release_date),
      genres = COALESCE(movies.genres, EXCLUDED.genres),
      updated_at = NOW()
    RETURNING id`
  return { id: rows[0].id }
}

const saveRating: Handler = async ({ user, body }) => {
  const rating = Number(body.rating)
  if (!(rating >= 0.5 && rating <= 10 && rating * 2 === Math.floor(rating * 2))) {
    throw new HttpError(400, 'rating must be between 0.5 and 10 in half steps')
  }
  const description = optText(body.description, 'description', 2000)
  const watchedDate = optDate(body.watched_date, 'watched_date')
  const dateType = ['exact', 'release', 'unknown'].includes(String(body.date_type)) ? String(body.date_type) : 'unknown'
  const isPrivate = body.is_private === true
  // Series only: how far they got. 'completed' ticks every aired episode; 'watching'/'dropped' can tick through a season.
  const seriesStatus = ['completed', 'watching', 'dropped'].includes(String(body.series_status)) ? String(body.series_status) : null
  const throughSeason = optInt(body.through_season, 'through_season')
  const sql = db()

  let ratingId: string
  if (body.id) {
    const rows = await sql`
      UPDATE ratings SET rating = ${rating}, description = ${description}, watched_date = ${watchedDate},
        date_type = ${dateType}, is_private = ${isPrivate},
        series_status = COALESCE(${seriesStatus}, series_status), updated_at = NOW()
      WHERE id = ${uuid(body.id, 'id')} AND user_id = ${user.id}
      RETURNING id, movie_id`
    if (!rows[0]) throw new HttpError(404, 'That rating no longer exists')
    ratingId = rows[0].id
    body.movie_id = rows[0].movie_id
  } else {
    const movieId = uuid(body.movie_id, 'movie_id')
    const inserted = await sql`
      INSERT INTO ratings (user_id, movie_id, rating, description, watched_date, date_type, is_private, series_status)
      VALUES (${user.id}, ${movieId}, ${rating}, ${description}, ${watchedDate}, ${dateType}, ${isPrivate}, ${seriesStatus})
      ON CONFLICT (user_id, movie_id) DO NOTHING
      RETURNING id`
    if (!inserted[0]) throw new HttpError(409, 'You already logged this title', 'already_rated')
    // Logging a title takes it off the watchlist: it's been watched now.
    await sql`DELETE FROM watchlist WHERE user_id = ${user.id} AND movie_id = ${movieId}`
    ratingId = inserted[0].id
  }

  if (seriesStatus === 'completed') await markSeriesWatched(user.id, String(body.movie_id), null)
  else if (seriesStatus && throughSeason !== null && throughSeason >= 1) await markSeriesWatched(user.id, String(body.movie_id), throughSeason)
  return { id: ratingId }
}

/** Still watching a series and not ready to rate: tick episodes through a season without logging a rating. */
const seriesProgress: Handler = async ({ user, body }) => {
  const movieId = uuid(body.movie_id, 'movie_id')
  const throughSeason = optInt(body.through_season, 'through_season')
  if (throughSeason !== null && throughSeason >= 1) await markSeriesWatched(user.id, movieId, throughSeason)
  return { status: 'saved' }
}

/**
 * Ticks off a series' aired episodes (all, or seasons 1..throughSeason) using TMDB's season list.
 * Episodes already ticked stay as they are; unaired episodes are skipped. Best effort: a TMDB hiccup
 * never fails the rating itself.
 */
async function markSeriesWatched(userId: string, movieId: string, throughSeason: number | null) {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey || !UUID.test(movieId)) return
  const sql = db()
  const found = await sql`SELECT tmdb_id FROM movies WHERE id = ${movieId} AND media_type = 'tv'`
  if (!found[0]?.tmdb_id) return
  try {
    const res = await fetch(`${TMDB}/tv/${found[0].tmdb_id}?api_key=${apiKey}`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return
    const data = (await res.json()) as {
      seasons?: { season_number: number; episode_count: number }[]
      episode_run_time?: number[]
      number_of_episodes?: number
      last_episode_to_air?: { season_number: number; episode_number: number; runtime?: number | null } | null
    }
    const last = data.last_episode_to_air
    const runtime = data.episode_run_time?.[0] ?? last?.runtime ?? null
    const seasons: number[] = []
    const numbers: number[] = []
    for (const season of data.seasons ?? []) {
      const n = season.season_number
      if (n < 1 || (throughSeason !== null && n > throughSeason)) continue
      if (last && n > last.season_number) continue
      const count = last && n === last.season_number ? Math.min(season.episode_count, last.episode_number) : season.episode_count
      for (let e = 1; e <= count && seasons.length < 5000; e++) {
        seasons.push(n)
        numbers.push(e)
      }
    }
    if (seasons.length === 0) return
    const runtimes = seasons.map(() => (runtime && runtime >= 1 && runtime <= 600 ? runtime : null))
    await sql`
      INSERT INTO watched_episodes (user_id, movie_id, season_number, episode_number, runtime_minutes)
      SELECT ${userId}::uuid, ${movieId}::uuid, x.season, x.episode, x.runtime
      FROM unnest(${seasons}::smallint[], ${numbers}::smallint[], ${runtimes}::int[]) AS x(season, episode, runtime)
      ON CONFLICT DO NOTHING`
    if (data.number_of_episodes) {
      await sql`UPDATE movies SET number_of_episodes = COALESCE(number_of_episodes, ${data.number_of_episodes}) WHERE id = ${movieId}`
    }
  } catch (error) {
    console.error('markSeriesWatched failed', error)
  }
}

/** Removes one of your own ratings. Its reactions and comments go with it (ON DELETE CASCADE). */
const deleteRating: Handler = async ({ user, params }) => {
  const rows = await db()`DELETE FROM ratings WHERE id = ${uuid(params[0], 'rating id')} AND user_id = ${user.id} RETURNING id`
  if (!rows[0]) throw new HttpError(404, "That rating is gone or isn't yours to remove")
  return { status: 'deleted' }
}

const addToWatchlist: Handler = async ({ user, body }) => {
  const movieId = uuid(body.movie_id, 'movie_id')
  const sql = db()
  const rated = await sql`SELECT 1 FROM ratings WHERE user_id = ${user.id} AND movie_id = ${movieId}`
  if (rated.length) throw new HttpError(409, 'You already logged this title', 'already_rated')
  await sql`INSERT INTO watchlist (user_id, movie_id) VALUES (${user.id}, ${movieId}) ON CONFLICT DO NOTHING`
  return { status: 'added' }
}

const removeFromWatchlist: Handler = async ({ user, params }) => {
  await db()`DELETE FROM watchlist WHERE user_id = ${user.id} AND movie_id = ${uuid(params[0], 'movie id')}`
  return { status: 'removed' }
}

async function assertRatingVisible(ratingId: string, viewer: string) {
  const rows = await db().query(
    `SELECT 1 FROM ratings r JOIN profiles p ON p.id = r.user_id WHERE r.id = $2 AND ${canSeeRating('r', 'p', '$1')}`,
    [viewer, ratingId],
  )
  if (!rows[0]) throw new HttpError(404, 'That rating is private or no longer exists')
}

const setReaction: Handler = async ({ user, body }) => {
  const ratingId = uuid(body.rating_id, 'rating_id')
  const sql = db()
  if (body.reaction === null) {
    await sql`DELETE FROM reactions WHERE rating_id = ${ratingId} AND user_id = ${user.id}`
    return { reaction: null }
  }
  if (body.reaction !== 'like' && body.reaction !== 'dislike') throw new HttpError(400, 'reaction must be like, dislike or null')
  await assertRatingVisible(ratingId, user.id)
  await sql`
    INSERT INTO reactions (rating_id, user_id, reaction) VALUES (${ratingId}, ${user.id}, ${body.reaction})
    ON CONFLICT (rating_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction, created_at = NOW()`
  return { reaction: body.reaction }
}

const addComment: Handler = async ({ user, body }) => {
  const content = optText(body.content, 'content', 500)
  if (!content) throw new HttpError(400, 'Write something before posting')
  await assertRatingVisible(uuid(body.rating_id, 'rating_id'), user.id)
  const rows = await db()`
    INSERT INTO comments (rating_id, user_id, content)
    VALUES (${uuid(body.rating_id, 'rating_id')}, ${user.id}, ${content})
    RETURNING id, rating_id, user_id, content`
  return { comment: rows[0] }
}

const deleteComment: Handler = async ({ user, params }) => {
  const rows = await db()`
    DELETE FROM comments c
    WHERE c.id = ${uuid(params[0], 'comment id')}
      AND (c.user_id = ${user.id}
           OR EXISTS (SELECT 1 FROM ratings r WHERE r.id = c.rating_id AND r.user_id = ${user.id}))
    RETURNING c.id`
  if (!rows[0]) throw new HttpError(404, "That comment is gone or isn't yours to delete")
  return { status: 'deleted' }
}

const dismissRecommendation: Handler = async ({ user, body }) => {
  await db()`
    INSERT INTO recommendation_feedback (user_id, tmdb_id) VALUES (${user.id}, ${int(body.tmdb_id, 'tmdb_id')})
    ON CONFLICT DO NOTHING`
  return { status: 'dismissed' }
}

const updateProfile: Handler = async ({ user, body }) => {
  const username = optText(body.username, 'username', 50)
  if (!username || !/^[A-Za-z0-9_]{3,50}$/.test(username)) {
    throw new HttpError(400, 'Username must be 3–50 letters, numbers or underscores')
  }
  // Photos are uploaded through PUT /avatar; the key is only honoured when sent.
  const touchesAvatar = 'avatar_url' in body
  const avatarUrl = optText(body.avatar_url, 'avatar_url', 500)
  if (avatarUrl && !/^https?:\/\//i.test(avatarUrl) && !avatarUrl.startsWith(`/api/app/avatars/${user.id}`)) {
    throw new HttpError(400, 'Profile photo link must start with http:// or https://')
  }

  try {
    const rows = await db()`
      UPDATE profiles SET
        display_name = ${optText(body.display_name, 'display_name', 100)},
        username = ${username},
        bio = ${optText(body.bio, 'bio', 1000)},
        avatar_url = CASE WHEN ${touchesAvatar} THEN ${avatarUrl} ELSE avatar_url END,
        is_private = CASE WHEN ${typeof body.is_private === 'boolean'} THEN ${body.is_private === true} ELSE is_private END,
        updated_at = NOW()
      WHERE id = ${user.id}
      RETURNING id, username, display_name, avatar_url, bio, is_private`
    return { profile: rows[0] }
  } catch (error) {
    if (pgErrorCode(error) === '23505') throw new HttpError(409, 'That username is taken. Try another one.', 'username_taken')
    throw error
  }
}

const uploadAvatar: Handler = async ({ user, body }) => {
  let parsed: ReturnType<typeof parseAvatarDataUrl>
  try {
    parsed = parseAvatarDataUrl(String(body.image ?? ''))
  } catch (error) {
    throw new HttpError(400, (error as Error).message, 'invalid_photo')
  }
  const url = `/api/app/avatars/${user.id}?v=${Date.now()}`
  const sql = db()
  const [, rows] = await sql.transaction([
    sql`INSERT INTO avatars (user_id, mime, data_b64) VALUES (${user.id}, ${parsed.mime}, ${parsed.base64})
        ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data_b64 = EXCLUDED.data_b64, updated_at = NOW()`,
    sql`UPDATE profiles SET avatar_url = ${url}, updated_at = NOW() WHERE id = ${user.id}
        RETURNING id, username, display_name, avatar_url, bio, is_private`,
  ])
  return { profile: rows[0] }
}

const removeAvatar: Handler = async ({ user }) => {
  const sql = db()
  const [, rows] = await sql.transaction([
    sql`DELETE FROM avatars WHERE user_id = ${user.id}`,
    sql`UPDATE profiles SET avatar_url = NULL, updated_at = NOW() WHERE id = ${user.id}
        RETURNING id, username, display_name, avatar_url, bio, is_private`,
  ])
  return { profile: rows[0] }
}

const avatarImage: Handler = async ({ params }) => {
  const rows = await db()`SELECT mime, data_b64 FROM avatars WHERE user_id = ${uuid(params[0], 'profile id')}`
  if (!rows[0]) throw new HttpError(404, 'No photo')
  // URLs carry ?v=<ms>, so a new upload gets a new URL and this copy can be cached for good.
  return new Response(new Uint8Array(Buffer.from(rows[0].data_b64, 'base64')), {
    headers: { 'Content-Type': rows[0].mime, 'Cache-Control': 'private, max-age=31536000, immutable' },
  })
}

const undoDismissRecommendation: Handler = async ({ user, params }) => {
  await db()`DELETE FROM recommendation_feedback WHERE user_id = ${user.id} AND tmdb_id = ${int(params[0], 'tmdb_id')}`
  return { status: 'restored' }
}

/** Columns for a person row as seen by viewer $1 (People page, follower lists). */
const peopleColumns = `p.id, p.username, p.display_name, p.avatar_url, p.bio, p.is_private,
       (SELECT COUNT(*)::int FROM follows WHERE following_id = p.id) AS followers,
       CASE WHEN ${canSeeProfile('p', '$1')}
         THEN (SELECT COUNT(*)::int FROM ratings WHERE user_id = p.id AND NOT is_private) END AS rating_count,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = p.id) AS is_following,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = p.id AND following_id = $1) AS follows_you`

/**
 * Who follows a profile, or whom it follows. Visible when the profile is: your own, public, or
 * private but following you. Newest follows first.
 */
const followList: Handler = async ({ user, params }) => {
  const username = decodeURIComponent(params[0] || '')
  const list = params[1] === 'following' ? 'following' : 'followers'
  const sql = db()
  const found = await sql.query(`SELECT p.id, ${canSeeProfile('p', '$1')} AS visible FROM profiles p WHERE p.username = $2`, [user.id, username])
  if (!found[0]) throw new HttpError(404, 'Profile not found')
  if (!found[0].visible) throw new HttpError(403, 'This profile is private', 'private_profile')
  const join = list === 'followers' ? 'f.follower_id = p.id AND f.following_id = $2' : 'f.following_id = p.id AND f.follower_id = $2'
  const rows = await sql.query(
    `SELECT ${peopleColumns}, f.created_at AS followed_at
     FROM follows f JOIN profiles p ON ${join}
     ORDER BY f.created_at DESC NULLS LAST, p.username
     LIMIT 500`,
    [user.id, found[0].id],
  )
  return { people: rows }
}

/** Your latest logs, for the "Recently watched" shelf in search. Private ones included: it's your own list. */
const recentLogs: Handler = async ({ user }) => {
  const rows = await db().query(
    `SELECT ${movieJson} AS movie, r.rating::float8 AS rating
     FROM ratings r JOIN movies m ON m.id = r.movie_id
     WHERE r.user_id = $1
     ORDER BY COALESCE(r.watched_date::timestamptz, r.created_at) DESC, r.created_at DESC
     LIMIT 8`,
    [user.id],
  )
  return { items: rows }
}

const TIER_KEYS = ['S', 'A', 'B', 'C', 'D', 'F'] as const

/**
 * Saves a dragged tier list: `tiers` maps each tier to rating ids in display order.
 * Only the signed-in user's own ratings are touched.
 */
const saveTiers: Handler = async ({ user, body }) => {
  const tiers = body.tiers as Record<string, unknown> | undefined
  if (!tiers || typeof tiers !== 'object') throw new HttpError(400, 'tiers must map S–F to lists of rating ids')
  const ids: string[] = []
  const keys: string[] = []
  const ranks: number[] = []
  for (const key of TIER_KEYS) {
    const list = tiers[key] ?? []
    if (!Array.isArray(list)) throw new HttpError(400, `tiers.${key} must be a list`)
    list.forEach((id, index) => {
      ids.push(uuid(id, `tiers.${key}`))
      keys.push(key)
      ranks.push(index)
    })
  }
  if (ids.length > 5000) throw new HttpError(400, 'Too many titles in one tier list')
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'A title can only sit in one tier')
  await db().query(
    `UPDATE ratings r SET tier_override = x.tier, tier_rank = x.rank
     FROM unnest($2::uuid[], $3::text[], $4::int[]) AS x(id, tier, rank)
     WHERE r.id = x.id AND r.user_id = $1`,
    [user.id, ids, keys, ranks],
  )
  return { status: 'saved' }
}

/** Puts one tier list (films or series) back to score bands. */
const resetTiers: Handler = async ({ user, url }) => {
  const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie'
  await db().query(
    `UPDATE ratings r SET tier_override = NULL, tier_rank = NULL
     FROM movies m WHERE m.id = r.movie_id AND r.user_id = $1 AND COALESCE(m.media_type, 'movie') = $2`,
    [user.id, kind],
  )
  return { status: 'reset' }
}

/** Find people by username or name. Empty query: suggestions, people you don't follow yet first. */
const searchPeople: Handler = async ({ user, url }) => {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 50)
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`)
  const rows = await db().query(
    // Wrapped in a subquery: Postgres can't use output aliases (follows_you…) inside ORDER BY expressions.
    `SELECT * FROM (
       SELECT ${peopleColumns}, (p.username ILIKE $4) AS prefix_match
       FROM profiles p
       WHERE p.id <> $1 AND ($2 = '' OR p.username ILIKE $3 OR p.display_name ILIKE $3)
     ) x
     ORDER BY ($2 <> '' AND x.prefix_match) DESC, (x.follows_you AND NOT x.is_following) DESC, x.is_following ASC, x.followers DESC, x.username
     LIMIT 30`,
    [user.id, q, `%${escaped}%`, `${escaped}%`],
  )
  return { people: rows }
}

/* ======================================================== more features */

/** Follows, likes and replies aimed at you, newest first. Unread = newer than the last time you opened them. */
const notifications: Handler = async ({ user }) => {
  const sql = db()
  const [seen, items] = await sql.transaction(
    [
      sql`SELECT notifications_seen_at FROM profiles WHERE id = ${user.id}`,
      sql.query(
        `SELECT * FROM (
           SELECT 'follow' AS kind, f.created_at AS at, p.username, p.display_name, p.avatar_url, NULL::text AS title, NULL::text AS detail,
                  EXISTS (SELECT 1 FROM follows b WHERE b.follower_id = $1 AND b.following_id = p.id) AS following_back
           FROM follows f JOIN profiles p ON p.id = f.follower_id WHERE f.following_id = $1
           UNION ALL
           SELECT 'like', x.created_at, p.username, p.display_name, p.avatar_url, m.title, NULL, NULL
           FROM reactions x JOIN ratings r ON r.id = x.rating_id JOIN movies m ON m.id = r.movie_id JOIN profiles p ON p.id = x.user_id
           WHERE r.user_id = $1 AND x.user_id <> $1 AND x.reaction = 'like'
           UNION ALL
           SELECT 'reply', c.created_at, p.username, p.display_name, p.avatar_url, m.title, c.content, NULL
           FROM comments c JOIN ratings r ON r.id = c.rating_id JOIN movies m ON m.id = r.movie_id JOIN profiles p ON p.id = c.user_id
           WHERE r.user_id = $1 AND c.user_id <> $1

           UNION ALL
           SELECT 'release', rr.release_date::timestamptz, p.username, p.display_name, p.avatar_url, m.title, NULL, NULL
           FROM release_reminders rr JOIN movies m ON m.id = rr.movie_id JOIN profiles p ON p.id = rr.user_id
           WHERE rr.user_id = $1 AND rr.release_date <= CURRENT_DATE AND rr.release_date > CURRENT_DATE - 30
         ) n ORDER BY at DESC NULLS LAST LIMIT 40`,
        [user.id],
      ),
    ],
    { readOnly: true },
  )
  const seenAt = seen[0]?.notifications_seen_at ? Date.parse(seen[0].notifications_seen_at) : 0
  const rows = items.map((item) => ({ ...item, unread: !!item.at && Date.parse(item.at) > seenAt }))
  return { items: rows, unread: rows.filter((item) => item.unread).length }
}

const markNotificationsSeen: Handler = async ({ user }) => {
  await db()`UPDATE profiles SET notifications_seen_at = NOW() WHERE id = ${user.id}`
  return { status: 'seen' }
}

/** Titles on your and your friends' watchlists that none of you have rated yet, most wanted first. */
const movieNight: Handler = async ({ user, url }) => {
  const ids = (url.searchParams.get('with') || '').split(',').filter(Boolean).slice(0, 8).map((id) => uuid(id, 'with'))
  const rows = await db().query(
    `WITH party AS (
       SELECT p.id, p.username FROM profiles p
       WHERE (p.id = $1 OR p.id = ANY($2::uuid[])) AND ${canSeeProfile('p', '$1')}
     )
     SELECT ${movieJson} AS movie, COUNT(*)::int AS wanted_by, array_agg(party.username ORDER BY party.username) AS names
     FROM watchlist w JOIN party ON party.id = w.user_id JOIN movies m ON m.id = w.movie_id
     WHERE NOT EXISTS (SELECT 1 FROM ratings r WHERE r.movie_id = m.id AND r.user_id IN (SELECT id FROM party))
     GROUP BY m.id
     ORDER BY COUNT(*) DESC, MAX(w.created_at) DESC
     LIMIT 40`,
    [user.id, ids],
  )
  return { titles: rows }
}

/** Your year in film: totals, favourites and records. Uses the watch date, or the log date when there isn't one. */
const wrapped: Handler = async ({ user, url }) => {
  const year = int(url.searchParams.get('year') || new Date().getUTCFullYear(), 'year')
  if (year < 1900 || year > 2100) throw new HttpError(400, 'year is out of range')
  const sql = db()
  const inYear = `EXTRACT(YEAR FROM COALESCE(r.watched_date, r.created_at::date)) = $2`
  const [totals, best, genres, months, episodes, binge] = await sql.transaction(
    [
      sql.query(
        `SELECT COUNT(*)::int AS titles,
           COUNT(*) FILTER (WHERE COALESCE(m.media_type, 'movie') = 'movie')::int AS films,
           COUNT(*) FILTER (WHERE m.media_type = 'tv')::int AS series,
           ROUND(AVG(r.rating), 1)::float8 AS average,
           COALESCE(SUM(CASE WHEN COALESCE(m.media_type, 'movie') = 'movie' THEN COALESCE(m.runtime_minutes, 0) END), 0)::int AS film_minutes
         FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = $1 AND ${inYear}`,
        [user.id, year],
      ),
      sql.query(
        `SELECT r.rating::float8 AS rating, ${movieJson} AS movie FROM ratings r JOIN movies m ON m.id = r.movie_id
         WHERE r.user_id = $1 AND ${inYear} ORDER BY r.rating DESC, r.created_at DESC LIMIT 5`,
        [user.id, year],
      ),
      sql.query(
        `SELECT g.name, COUNT(*)::int AS n FROM ratings r JOIN movies m ON m.id = r.movie_id
         CROSS JOIN LATERAL unnest(m.genres) AS g(name)
         WHERE r.user_id = $1 AND ${inYear} GROUP BY g.name ORDER BY n DESC, g.name LIMIT 3`,
        [user.id, year],
      ),
      sql.query(
        `SELECT EXTRACT(MONTH FROM COALESCE(r.watched_date, r.created_at::date))::int AS month, COUNT(*)::int AS n
         FROM ratings r WHERE r.user_id = $1 AND ${inYear} GROUP BY 1 ORDER BY 1`,
        [user.id, year],
      ),
      sql`SELECT COUNT(*)::int AS episodes, COALESCE(SUM(COALESCE(runtime_minutes, 45)), 0)::int AS minutes
          FROM watched_episodes WHERE user_id = ${user.id} AND EXTRACT(YEAR FROM watched_at) = ${year}`,
      sql`SELECT COUNT(*)::int AS n, (watched_at AT TIME ZONE 'UTC')::date AS day
          FROM watched_episodes WHERE user_id = ${user.id} AND EXTRACT(YEAR FROM watched_at) = ${year}
          GROUP BY 2 ORDER BY 1 DESC LIMIT 1`,
    ],
    { readOnly: true },
  )
  const t = totals[0]
  return {
    year,
    titles: t.titles,
    films: t.films,
    series: t.series,
    average: t.average,
    hours: Math.round((t.film_minutes + episodes[0].minutes) / 60),
    episodes: episodes[0].episodes,
    best: best.map((row) => ({ ...row.movie, rating: row.rating })),
    genres: genres.map((row) => ({ name: row.name, count: row.n })),
    months: Array.from({ length: 12 }, (_, i) => months.find((row) => row.month === i + 1)?.n ?? 0),
    binge: binge[0] ? { episodes: binge[0].n, day: binge[0].day } : null,
  }
}

interface AiredEpisode {
  season_number: number
  episode_number: number
  name?: string
  air_date?: string
}
const episodeCache = new Map<number, { at: number; last: AiredEpisode | null }>()

/** Episodes that aired in the last three weeks for series you're following and haven't watched yet. */
const newEpisodes: Handler = async ({ user }) => {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) return { items: [] }
  const tracked = await db().query(
    `SELECT ${movieJson} AS movie, MAX(e.season_number * 10000 + e.episode_number)::int AS seen
     FROM watched_episodes e JOIN movies m ON m.id = e.movie_id
     WHERE e.user_id = $1 AND e.season_number > 0 AND m.tmdb_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.user_id = $1 AND r.movie_id = m.id AND r.series_status = 'dropped')
     GROUP BY m.id ORDER BY MAX(e.watched_at) DESC LIMIT 15`,
    [user.id],
  )
  const cutoff = Date.now() - 21 * 24 * 3600 * 1000
  const items = await Promise.all(
    tracked.map(async (row) => {
      const tmdbId = row.movie.tmdb_id as number
      let cached = episodeCache.get(tmdbId)
      if (!cached || Date.now() - cached.at > 6 * 3600 * 1000) {
        try {
          const res = await fetch(`${TMDB}/tv/${tmdbId}?api_key=${apiKey}`, { signal: AbortSignal.timeout(6000) })
          const data = res.ok ? ((await res.json()) as { last_episode_to_air?: AiredEpisode | null }) : null
          cached = { at: Date.now(), last: data?.last_episode_to_air ?? null }
          episodeCache.set(tmdbId, cached)
        } catch {
          return null
        }
      }
      const last = cached.last
      if (!last?.air_date || Date.parse(last.air_date) < cutoff) return null
      if (last.season_number * 10000 + last.episode_number <= row.seen) return null
      return { movie: row.movie, season: last.season_number, episode: last.episode_number, name: last.name ?? null, air_date: last.air_date }
    }),
  )
  return { items: items.filter(Boolean).slice(0, 10) }
}

const TMDB_GENRES: Record<'movie' | 'tv', Record<string, number>> = {
  movie: { action: 28, adventure: 12, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, family: 10751, fantasy: 14, history: 36, horror: 27, music: 10402, mystery: 9648, romance: 10749, 'sci-fi': 878, thriller: 53, war: 10752, western: 37 },
  tv: { action: 10759, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, family: 10751, fantasy: 10765, mystery: 9648, 'sci-fi': 10765, war: 10768, western: 37, reality: 10764, kids: 10762 },
}

/** Discover filters: genre, decade and length, most popular first. */
const browse: Handler = async ({ url }) => {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) throw new HttpError(503, 'The movie database isn’t connected right now')
  const type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie'
  const params = new URLSearchParams({ sort_by: 'popularity.desc', 'vote_count.gte': type === 'tv' ? '100' : '200' })
  const genre = TMDB_GENRES[type][url.searchParams.get('genre') || '']
  if (genre) params.set('with_genres', String(genre))
  const decade = Number(url.searchParams.get('decade'))
  if (Number.isInteger(decade) && decade >= 1920 && decade <= 2030) {
    const field = type === 'tv' ? 'first_air_date' : 'primary_release_date'
    params.set(`${field}.gte`, `${decade}-01-01`)
    params.set(`${field}.lte`, `${decade + 9}-12-31`)
  }
  const length = url.searchParams.get('length')
  if (type === 'movie' && length === 'short') params.set('with_runtime.lte', '100')
  if (type === 'movie' && length === 'medium') {
    params.set('with_runtime.gte', '100')
    params.set('with_runtime.lte', '140')
  }
  if (type === 'movie' && length === 'long') params.set('with_runtime.gte', '140')
  return { items: await tmdbRow(`/discover/${type}?${params}`, type, apiKey) }
}

/** Quick rate deck: the most-voted titles on TMDB (the ones people have most likely seen), minus what you've rated. */
const quickRateDeck: Handler = async ({ user, url }) => {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) throw new HttpError(503, 'The movie database isn’t connected right now')
  const type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie'
  const page = Math.min(250, Math.max(1, Math.trunc(Number(url.searchParams.get('page')) || 1)))
  const params = new URLSearchParams({ sort_by: 'vote_count.desc' })
  const decade = Number(url.searchParams.get('decade'))
  if (Number.isInteger(decade) && decade >= 1920 && decade <= 2030) {
    const field = type === 'tv' ? 'first_air_date' : 'primary_release_date'
    params.set(`${field}.gte`, `${decade}-01-01`)
    params.set(`${field}.lte`, `${decade + 9}-12-31`)
  }
  const [lists, rated] = await Promise.all([
    Promise.all([page * 2 - 1, page * 2].map((p) => tmdbList(`/discover/${type}?${params}&page=${p}`, apiKey))),
    db()`SELECT m.tmdb_id FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = ${user.id} AND COALESCE(m.media_type, 'movie') = ${type}`,
  ])
  const ratedIds = new Set(rated.map((row) => row.tmdb_id as number))
  const items = lists
    .flat()
    .filter((item) => item.poster_path && !ratedIds.has(item.id))
    .map((item) => toPoster(item as TrendingItem, type))
  return { items, page }
}

/* ----------------------------------------------------------------- lists */

const listJson = `json_build_object('id', l.id, 'name', l.name, 'description', l.description, 'is_private', l.is_private,
  'updated_at', l.updated_at, 'owner', json_build_object('username', o.username, 'display_name', o.display_name),
  'item_count', (SELECT COUNT(*)::int FROM list_items li WHERE li.list_id = l.id),
  'covers', COALESCE((SELECT json_agg(x.poster_path) FROM (SELECT m.poster_path FROM list_items li JOIN movies m ON m.id = li.movie_id
     WHERE li.list_id = l.id AND m.poster_path IS NOT NULL ORDER BY li.added_at DESC LIMIT 4) x), '[]'::json))`

/** A list is visible to its owner, or to anyone who can see the owner's profile when it isn't private. */
const canSeeList = (viewer: string) => `(l.user_id = ${viewer} OR (NOT l.is_private AND ${canSeeProfile('o', viewer)}))`

const listsFor: Handler = async ({ user, url }) => {
  const username = url.searchParams.get('user')
  const rows = await db().query(
    `SELECT ${listJson} AS list FROM lists l JOIN profiles o ON o.id = l.user_id
     WHERE ${username ? 'o.username = $2' : 'l.user_id = $1'} AND ${canSeeList('$1')}
     ORDER BY l.updated_at DESC`,
    username ? [user.id, username] : [user.id],
  )
  return { lists: rows.map((row) => row.list) }
}

const createList: Handler = async ({ user, body }) => {
  const name = optText(body.name, 'name', 80)
  if (!name) throw new HttpError(400, 'Give the list a name')
  const rows = await db()`
    INSERT INTO lists (user_id, name, description, is_private)
    VALUES (${user.id}, ${name}, ${optText(body.description, 'description', 500)}, ${body.is_private === true})
    RETURNING id`
  return { id: rows[0].id }
}

const getList: Handler = async ({ user, params }) => {
  const id = uuid(params[0], 'list id')
  const sql = db()
  const found = await sql.query(
    `SELECT ${listJson} AS list, l.user_id FROM lists l JOIN profiles o ON o.id = l.user_id WHERE l.id = $2 AND ${canSeeList('$1')}`,
    [user.id, id],
  )
  if (!found[0]) throw new HttpError(404, 'That list is private or no longer exists')
  const items = await sql.query(
    `SELECT ${movieJson} AS movie FROM list_items li JOIN movies m ON m.id = li.movie_id WHERE li.list_id = $1 ORDER BY li.added_at DESC`,
    [id],
  )
  return { list: found[0].list, own: found[0].user_id === user.id, items: items.map((row) => row.movie) }
}

const updateList: Handler = async ({ user, params, body }) => {
  const name = optText(body.name, 'name', 80)
  if (!name) throw new HttpError(400, 'Give the list a name')
  const rows = await db()`
    UPDATE lists SET name = ${name}, description = ${optText(body.description, 'description', 500)},
      is_private = ${body.is_private === true}, updated_at = NOW()
    WHERE id = ${uuid(params[0], 'list id')} AND user_id = ${user.id} RETURNING id`
  if (!rows[0]) throw new HttpError(404, 'That list no longer exists')
  return { status: 'saved' }
}

const deleteList: Handler = async ({ user, params }) => {
  await db()`DELETE FROM lists WHERE id = ${uuid(params[0], 'list id')} AND user_id = ${user.id}`
  return { status: 'deleted' }
}

const setListItem: Handler = async ({ user, params, body }) => {
  const listId = uuid(params[0], 'list id')
  const movieId = uuid(body.movie_id, 'movie_id')
  const sql = db()
  const own = await sql`SELECT 1 FROM lists WHERE id = ${listId} AND user_id = ${user.id}`
  if (!own[0]) throw new HttpError(404, 'That list no longer exists')
  if (body.add === false) await sql`DELETE FROM list_items WHERE list_id = ${listId} AND movie_id = ${movieId}`
  else await sql`INSERT INTO list_items (list_id, movie_id) VALUES (${listId}, ${movieId}) ON CONFLICT DO NOTHING`
  await sql`UPDATE lists SET updated_at = NOW() WHERE id = ${listId}`
  return { status: 'saved' }
}

/** Your lists, each flagged if it already holds the given title (for "Add to list"). */
const myListsFor: Handler = async ({ user, url }) => {
  const movieId = url.searchParams.get('movie_id')
  const rows = await db().query(
    `SELECT l.id, l.name, l.is_private, (SELECT COUNT(*)::int FROM list_items li WHERE li.list_id = l.id) AS item_count,
       ${movieId ? 'EXISTS (SELECT 1 FROM list_items li WHERE li.list_id = l.id AND li.movie_id = $2)' : 'false'} AS contains
     FROM lists l WHERE l.user_id = $1 ORDER BY l.updated_at DESC`,
    movieId ? [user.id, uuid(movieId, 'movie_id')] : [user.id],
  )
  return { lists: rows }
}

/* --------------------------------------------------------------- account */

/** Everything stored about you, as a JSON file download. */
const exportAccount: Handler = async ({ user }) => {
  const sql = db()
  const [profile, ratings, watchlist, top5, episodes, follows, followers, comments, reactions, lists] = await sql.transaction(
    [
      sql`SELECT id, email, username, display_name, bio, avatar_url, is_private, created_at FROM profiles WHERE id = ${user.id}`,
      sql.query(`SELECT r.rating::float8, r.description, r.watched_date, r.date_type, r.is_private, r.series_status, r.created_at, ${movieJson} AS title FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE r.user_id = $1 ORDER BY r.created_at`, [user.id]),
      sql.query(`SELECT w.created_at, ${movieJson} AS title FROM watchlist w JOIN movies m ON m.id = w.movie_id WHERE w.user_id = $1`, [user.id]),
      sql.query(`SELECT t.rank, ${movieJson} AS title FROM top5_items t JOIN movies m ON m.id = t.movie_id WHERE t.user_id = $1 ORDER BY t.rank`, [user.id]),
      sql.query(`SELECT m.title, e.season_number, e.episode_number, e.watched_at FROM watched_episodes e JOIN movies m ON m.id = e.movie_id WHERE e.user_id = $1 ORDER BY e.watched_at`, [user.id]),
      sql`SELECT p.username, f.created_at FROM follows f JOIN profiles p ON p.id = f.following_id WHERE f.follower_id = ${user.id}`,
      sql`SELECT p.username, f.created_at FROM follows f JOIN profiles p ON p.id = f.follower_id WHERE f.following_id = ${user.id}`,
      sql`SELECT c.content, c.created_at FROM comments c WHERE c.user_id = ${user.id}`,
      sql`SELECT x.reaction, x.created_at FROM reactions x WHERE x.user_id = ${user.id}`,
      sql.query(`SELECT l.name, l.description, l.is_private, COALESCE((SELECT json_agg(m.title) FROM list_items li JOIN movies m ON m.id = li.movie_id WHERE li.list_id = l.id), '[]'::json) AS titles FROM lists l WHERE l.user_id = $1`, [user.id]),
    ],
    { readOnly: true },
  )
  const body = JSON.stringify({ exported_at: new Date().toISOString(), profile: profile[0], ratings, watchlist, top5, episodes, following: follows, followers, comments, reactions, lists }, null, 2)
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="absolutecinema-${profile[0]?.username ?? 'export'}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}

/** Deletes your profile and everything attached to it (ratings, lists, follows, photo…) via ON DELETE CASCADE. */
const deleteAccount: Handler = async ({ user, body }) => {
  const rows = await db()`SELECT username FROM profiles WHERE id = ${user.id}`
  if (!rows[0] || body.confirm !== rows[0].username) throw new HttpError(400, 'Type your username to confirm', 'confirm_mismatch')
  await db()`DELETE FROM profiles WHERE id = ${user.id}`
  return { status: 'deleted' }
}

/* ------------------------------------------------- recommend to friends */

/** Recommend a title to people who follow you or whom you follow. Re-sending updates the note and date. */
const sendRecommendation: Handler = async ({ user, body }) => {
  const movieId = uuid(body.movie_id, 'movie_id')
  const to = Array.isArray(body.to) ? body.to : []
  if (to.length === 0 || to.length > 50) throw new HttpError(400, 'Pick 1 to 50 people')
  const recipients = to.map((id) => uuid(id, 'to'))
  const note = optText(body.note, 'note', 300)
  const rows = await db().query(
    `INSERT INTO messages (from_user, to_user, movie_id, body)
     SELECT $1, p.id, $2, $3 FROM profiles p
     WHERE p.id = ANY($4::uuid[]) AND p.id <> $1 AND ${friendSql('$1', 'p.id')}
     RETURNING to_user`,
    [user.id, movieId, note, recipients],
  )
  return { sent: rows.length }
}

/* ------------------------------------------------------------- messages */

/** Friends = either of you follows the other. Only friends can message each other. */
const friendSql = (a: string, b: string) =>
  `(EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ${a} AND f.following_id = ${b})
    OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ${b} AND f.following_id = ${a}))`

const messageJson = `json_build_object(
  'id', msg.id, 'from_me', msg.from_user = $1, 'body', msg.body, 'created_at', msg.created_at, 'read_at', msg.read_at,
  'movie', CASE WHEN m.id IS NULL THEN NULL ELSE ${movieJson} END,
  'my_rating', (SELECT r.rating::float8 FROM ratings r WHERE r.user_id = $1 AND r.movie_id = msg.movie_id))`

/** Your chats, newest first: the other person, the last message and how many you haven't read. */
const conversations: Handler = async ({ user }) => {
  const rows = await db().query(
    `WITH mine AS (
       SELECT msg.*, CASE WHEN msg.from_user = $1 THEN msg.to_user ELSE msg.from_user END AS partner
       FROM messages msg WHERE msg.from_user = $1 OR msg.to_user = $1
     ), last AS (
       SELECT DISTINCT ON (partner) * FROM mine ORDER BY partner, created_at DESC
     )
     SELECT p.id, p.username, p.display_name, p.avatar_url,
       l.body, l.from_user = $1 AS from_me, l.created_at, mv.title AS movie_title,
       (SELECT count(*)::int FROM mine u WHERE u.partner = l.partner AND u.to_user = $1 AND u.read_at IS NULL) AS unread
     FROM last l JOIN profiles p ON p.id = l.partner LEFT JOIN movies mv ON mv.id = l.movie_id
     ORDER BY l.created_at DESC
     LIMIT 60`,
    [user.id],
  )
  return { conversations: rows, unread: rows.reduce((sum, row) => sum + Number(row.unread), 0) }
}

const unreadMessages: Handler = async ({ user }) => {
  const rows = await db()`SELECT count(*)::int AS n FROM messages WHERE to_user = ${user.id} AND read_at IS NULL`
  return { unread: rows[0]?.n ?? 0 }
}

/** One chat, oldest first (50 at a time, `before` pages back). Opening it marks their messages read. */
const thread: Handler = async ({ user, params, url }) => {
  const sql = db()
  const people = await sql`SELECT id, username, display_name, avatar_url FROM profiles WHERE lower(username) = lower(${decodeURIComponent(params[0])})`
  const partner = people[0]
  if (!partner) throw new HttpError(404, 'No one with that username')
  const before = url.searchParams.get('before')
  const beforeTs = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : null
  const [rows, friends] = await sql.transaction([
    sql.query(
      `SELECT * FROM (
         SELECT ${messageJson} AS message, msg.created_at FROM messages msg LEFT JOIN movies m ON m.id = msg.movie_id
         WHERE ((msg.from_user = $1 AND msg.to_user = $2) OR (msg.from_user = $2 AND msg.to_user = $1))
           AND ($3::timestamptz IS NULL OR msg.created_at < $3::timestamptz)
         ORDER BY msg.created_at DESC LIMIT 50
       ) x ORDER BY created_at ASC`,
      [user.id, partner.id, beforeTs],
    ),
    sql.query(`SELECT ${friendSql('$1', '$2')} AS ok`, [user.id, partner.id]),
    sql`UPDATE messages SET read_at = NOW() WHERE to_user = ${user.id} AND from_user = ${partner.id} AND read_at IS NULL`,
  ])
  return { partner, canMessage: !!friends[0]?.ok, messages: rows.map((row) => row.message), hasMore: rows.length === 50 }
}

const sendMessage: Handler = async ({ user, body }) => {
  const text = optText(body.body, 'body', 1000)
  const movieId = body.movie_id == null ? null : uuid(body.movie_id, 'movie_id')
  if (!text && !movieId) throw new HttpError(400, 'Write something or pick a title')
  const sql = db()
  const rows = await sql.query(
    `WITH sent AS (
       INSERT INTO messages (from_user, to_user, movie_id, body)
       SELECT $1, p.id, $2, $3 FROM profiles p
       WHERE lower(p.username) = lower($4) AND p.id <> $1 AND ${friendSql('$1', 'p.id')}
       RETURNING *
     )
     SELECT ${messageJson} AS message FROM sent msg LEFT JOIN movies m ON m.id = msg.movie_id`,
    [user.id, movieId, text, String(body.to ?? '')],
  )
  if (!rows[0]) throw new HttpError(403, 'You can message people you follow or who follow you')
  return { message: rows[0].message }
}

const deleteMessage: Handler = async ({ user, params }) => {
  await db()`DELETE FROM messages WHERE id = ${uuid(params[0], 'id')} AND from_user = ${user.id}`
  return { status: 'deleted' }
}

/* ------------------------------------------------------ release reminders */

const reminderStatus: Handler = async ({ user, url }) => {
  const movieId = url.searchParams.get('movie_id')
  if (!movieId) return { on: false }
  const rows = await db()`SELECT 1 FROM release_reminders WHERE user_id = ${user.id} AND movie_id = ${uuid(movieId, 'movie_id')}`
  return { on: rows.length > 0 }
}

const setReminder: Handler = async ({ user, body }) => {
  const movieId = uuid(body.movie_id, 'movie_id')
  const date = optDate(body.release_date, 'release_date')
  if (!date) throw new HttpError(400, 'release_date is required')
  await db()`
    INSERT INTO release_reminders (user_id, movie_id, release_date) VALUES (${user.id}, ${movieId}, ${date})
    ON CONFLICT (user_id, movie_id) DO UPDATE SET release_date = EXCLUDED.release_date`
  return { on: true }
}

const removeReminder: Handler = async ({ user, params }) => {
  await db()`DELETE FROM release_reminders WHERE user_id = ${user.id} AND movie_id = ${uuid(params[0], 'movie_id')}`
  return { on: false }
}

const follow: Handler = async ({ user, params }) => {
  const target = uuid(params[0], 'profile id')
  if (target === user.id) throw new HttpError(400, "You can't follow yourself")
  await db()`INSERT INTO follows (follower_id, following_id) VALUES (${user.id}, ${target}) ON CONFLICT DO NOTHING`
  return { following: true }
}

const unfollow: Handler = async ({ user, params }) => {
  await db()`DELETE FROM follows WHERE follower_id = ${user.id} AND following_id = ${uuid(params[0], 'profile id')}`
  return { following: false }
}

const replaceTop5: Handler = async ({ user, body }) => {
  const items = Array.isArray(body.items) ? body.items : null
  if (!items || items.length > 5) throw new HttpError(400, 'items must be a list of up to 5 picks')
  const ranks = items.map((item) => int((item as Record<string, unknown>).rank, 'rank'))
  const movieIds = items.map((item) => uuid((item as Record<string, unknown>).movie_id, 'movie_id'))
  if (ranks.some((r) => r < 1 || r > 5) || new Set(ranks).size !== ranks.length || new Set(movieIds).size !== movieIds.length) {
    throw new HttpError(400, 'Each pick needs a unique rank from 1 to 5 and a different title')
  }
  const sql = db()
  await sql.transaction([
    sql`DELETE FROM top5_items WHERE user_id = ${user.id}`,
    sql`INSERT INTO top5_items (user_id, rank, movie_id)
        SELECT ${user.id}::uuid, x.rank, x.movie_id FROM unnest(${ranks}::smallint[], ${movieIds}::uuid[]) AS x(rank, movie_id)`,
  ])
  return { status: 'saved' }
}

/* --------------------------------------------------------------- router */

const routes: Array<[method: string, pattern: RegExp, handler: Handler]> = [
  ['GET', /^me$/, me],
  ['GET', /^home$/, home],
  ['GET', /^social$/, social],
  ['GET', /^recommendations$/, recommendations],
  ['PUT', /^series-progress$/, seriesProgress],
  ['GET', /^discover\/(trending-movies|trending-tv|top-movies|top-tv|award-movies|award-tv|because)$/, discoverList],
  ['GET', /^people$/, searchPeople],
  ['GET', /^reminders$/, reminderStatus],
  ['PUT', /^reminders$/, setReminder],
  ['DELETE', /^reminders\/([^/]+)$/, removeReminder],
  ['GET', /^feed$/, feed],
  ['POST', /^recommend$/, sendRecommendation],
  ['GET', /^conversations$/, conversations],
  ['GET', /^messages\/unread$/, unreadMessages],
  ['GET', /^messages\/([^/]+)$/, thread],
  ['POST', /^messages$/, sendMessage],
  ['DELETE', /^message\/([^/]+)$/, deleteMessage],
  ['GET', /^notifications$/, notifications],
  ['PUT', /^notifications\/seen$/, markNotificationsSeen],
  ['GET', /^movie-night$/, movieNight],
  ['GET', /^wrapped$/, wrapped],
  ['GET', /^new-episodes$/, newEpisodes],
  ['GET', /^browse$/, browse],
  ['GET', /^quick-rate$/, quickRateDeck],
  ['GET', /^lists$/, listsFor],
  ['POST', /^lists$/, createList],
  ['GET', /^my-lists$/, myListsFor],
  ['GET', /^lists\/([^/]+)$/, getList],
  ['PATCH', /^lists\/([^/]+)$/, updateList],
  ['DELETE', /^lists\/([^/]+)$/, deleteList],
  ['PUT', /^lists\/([^/]+)\/items$/, setListItem],
  ['GET', /^account\/export$/, exportAccount],
  ['DELETE', /^account$/, deleteAccount],
  ['GET', /^profiles\/([^/]+)\/(followers|following)$/, followList],
  ['GET', /^recent-logs$/, recentLogs],
  ['PUT', /^tiers$/, saveTiers],
  ['DELETE', /^tiers$/, resetTiers],
  ['GET', /^profiles\/([^/]+)$/, profileByUsername],
  ['PATCH', /^profile$/, updateProfile],
  ['PUT', /^avatar$/, uploadAvatar],
  ['DELETE', /^avatar$/, removeAvatar],
  ['GET', /^avatars\/([^/]+)$/, avatarImage],
  ['DELETE', /^recommendation-feedback\/(\d+)$/, undoDismissRecommendation],
  ['POST', /^movies$/, ensureMovie],
  ['GET', /^titles\/(\d+)\/status$/, titleStatus],
  ['GET', /^episodes\/([^/]+)$/, watchedEpisodes],
  ['PUT', /^episodes$/, setEpisodes],
  ['GET', /^continue-watching$/, continueWatching],
  ['POST', /^ratings$/, saveRating],
  ['DELETE', /^ratings\/([^/]+)$/, deleteRating],
  ['POST', /^watchlist$/, addToWatchlist],
  ['DELETE', /^watchlist\/([^/]+)$/, removeFromWatchlist],
  ['PUT', /^reactions$/, setReaction],
  ['POST', /^comments$/, addComment],
  ['DELETE', /^comments\/([^/]+)$/, deleteComment],
  ['POST', /^recommendation-feedback$/, dismissRecommendation],
  ['PUT', /^follows\/([^/]+)$/, follow],
  ['DELETE', /^follows\/([^/]+)$/, unfollow],
  ['PUT', /^top5$/, replaceTop5],
]

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api\/app\/?/, '').replace(/\/$/, '')
  const pathMatches = routes.filter(([, pattern]) => pattern.test(path))
  if (pathMatches.length === 0) return json(404, { error: 'Not found' })
  const route = pathMatches.find(([method]) => method === request.method)
  if (!route) return json(405, { error: 'Method not allowed' })

  try {
    const user = await getSessionUser(request)
    if (!user) throw new HttpError(401, 'Sign in to continue', 'unauthenticated')

    let body: Record<string, unknown> = {}
    if (request.method !== 'GET' && request.method !== 'DELETE') {
      const text = await request.text()
      if (text.trim()) {
        try {
          const parsed = JSON.parse(text)
          body = parsed && typeof parsed === 'object' ? parsed : {}
        } catch {
          throw new HttpError(400, 'Request body must be JSON')
        }
      }
    }

    const params = path.match(route[1])!.slice(1)
    const result = await route[2]({ user, url, params, body })
    return result instanceof Response ? result : json(200, result)
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message, code: error.code })
    const code = pgErrorCode(error)
    if (code === '23505') return json(409, { error: 'That already exists', code: 'conflict' })
    if (code === '23503') return json(400, { error: 'That title or person no longer exists', code: 'missing_reference' })
    if (code === '23514' || code === '22P02') return json(400, { error: 'Some of the values are invalid', code: 'invalid' })
    console.error('api/app error', request.method, path, error)
    return json(500, { error: 'Something went wrong on our side. Try again.' })
  }
}

export const GET = handle
export const POST = handle
export const PUT = handle
export const PATCH = handle
export const DELETE = handle
