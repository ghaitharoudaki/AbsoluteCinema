-- AbsoluteCinema schema for Neon (Postgres 16+).
--
-- Ported from supabase/migrations. Differences from the Supabase version:
--   * No auth schema: profiles carry the Google email that Auth.js matches on sign-in.
--   * No row-level security: every query runs server-side in /api/app, which scopes
--     writes to the signed-in user. Rules that RLS enforced are noted inline.
--   * movies.id and ratings.id are UUIDs, matching the live database (later
--     migrations referenced them as UUID even though 00001 declared BIGSERIAL).
--   * The legacy `top5` array table is gone; the migration script converts it.
--
-- Safe to re-run: everything is IF NOT EXISTS / OR REPLACE. (gen_random_uuid is built in since Postgres 13.)


CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT,                              -- matched case-insensitively at sign-in
  username VARCHAR(50) UNIQUE NOT NULL,
  display_name VARCHAR(100),
  avatar_url VARCHAR(500),
  bio TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower ON profiles (lower(email));

CREATE TABLE IF NOT EXISTS movies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tmdb_id INTEGER UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  year INTEGER,
  poster_path VARCHAR(500),
  overview TEXT,
  genre VARCHAR(100),
  media_type VARCHAR(20) DEFAULT 'movie',
  genres TEXT[],
  release_year INTEGER,
  runtime_minutes INTEGER,
  episode_run_time INTEGER,
  number_of_episodes INTEGER,
  release_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Only the owner may insert/update their rating (enforced in /api/app/ratings).
CREATE TABLE IF NOT EXISTS ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rating NUMERIC(3, 1) NOT NULL CONSTRAINT ratings_rating_check
    CHECK (rating >= 0.5 AND rating <= 10 AND (rating * 2) = FLOOR(rating * 2)),
  description TEXT,
  watched_date DATE,
  date_type VARCHAR(20),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, movie_id)
);
CREATE INDEX IF NOT EXISTS idx_ratings_user_id ON ratings(user_id);
CREATE INDEX IF NOT EXISTS idx_ratings_movie_id ON ratings(movie_id);
CREATE INDEX IF NOT EXISTS idx_ratings_created_at ON ratings(created_at DESC);

-- Privacy. A private log is seen only by its owner. A private profile shows its ratings, lists
-- and Top 5 only to people the owner follows (owner follows viewer ⇒ viewer may see).
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;

-- Series only: how far they got. completed = every aired episode; watching = still going; dropped = gave up.
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS series_status VARCHAR(12);
DO $$ BEGIN
  ALTER TABLE ratings ADD CONSTRAINT ratings_series_status_check CHECK (series_status IN ('completed', 'watching', 'dropped'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Notifications are derived from follows, likes and replies; this marks what the user has seen.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS notifications_seen_at TIMESTAMPTZ;

-- Custom lists ("Comfort films", "Best of 2026"). Private lists are owner-only.
CREATE TABLE IF NOT EXISTS lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL CHECK (char_length(trim(name)) >= 1),
  description TEXT,
  is_private BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lists_user ON lists(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS list_items (
  list_id UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (list_id, movie_id)
);

-- Titles recommended from one member to another (only between people linked by a follow).
CREATE TABLE IF NOT EXISTS title_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  to_user UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  note VARCHAR(300),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (from_user, to_user, movie_id),
  CHECK (from_user <> to_user)
);
CREATE INDEX IF NOT EXISTS idx_title_recs_to ON title_recommendations(to_user, created_at DESC);

-- Direct messages between friends. A message is text, a title (recommendation), or both.
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  to_user UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID REFERENCES movies(id) ON DELETE CASCADE,
  body VARCHAR(1000),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  CHECK (from_user <> to_user),
  CHECK (movie_id IS NOT NULL OR body IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_user, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(from_user, created_at DESC);
-- Earlier title recommendations become chat messages (same id, so this runs once).
INSERT INTO messages (id, from_user, to_user, movie_id, body, created_at, read_at)
SELECT id, from_user, to_user, movie_id, note, created_at, created_at FROM title_recommendations
ON CONFLICT (id) DO NOTHING;

-- "Remind me when it's out": a notification on release day for upcoming titles.
CREATE TABLE IF NOT EXISTS release_reminders (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  release_date DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, movie_id)
);

-- Tier list placement. NULL = the band the score earns; set when the user drags a poster.
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS tier_override VARCHAR(1);
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS tier_rank INTEGER;
DO $$ BEGIN
  ALTER TABLE ratings ADD CONSTRAINT ratings_tier_override_check CHECK (tier_override IN ('S', 'A', 'B', 'C', 'D', 'F'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS follows (
  follower_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);

CREATE TABLE IF NOT EXISTS top5_items (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rank SMALLINT NOT NULL CHECK (rank BETWEEN 1 AND 5),
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, rank),
  UNIQUE (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS reactions (
  rating_id UUID NOT NULL REFERENCES ratings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'dislike')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (rating_id, user_id)
);

-- Delete allowed for the comment author or the rating's owner (enforced in API).
CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rating_id UUID NOT NULL REFERENCES ratings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_comments_rating ON comments(rating_id, created_at);

-- Private to each user (enforced in API).
CREATE TABLE IF NOT EXISTS recommendation_feedback (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tmdb_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, tmdb_id)
);

-- Uploaded profile photos: already cropped/resized in the browser (512 px, ~50 KB).
-- profiles.avatar_url points at /api/app/avatars/<id>?v=<ms> when a row exists here.
CREATE TABLE IF NOT EXISTS avatars (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  mime TEXT NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  data_b64 TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Not used by the app yet; kept so existing rows survive the move.
CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  predicted_avg NUMERIC(3, 1),
  actual_avg NUMERIC(3, 1),
  is_correct BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, movie_id)
);

-- One row per episode a user has ticked off. Independent of rating the series:
-- you can track a show before (or without) scoring it. Owner-only writes (enforced in API).
CREATE TABLE IF NOT EXISTS watched_episodes (
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  movie_id UUID NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  season_number SMALLINT NOT NULL CHECK (season_number >= 0),
  episode_number SMALLINT NOT NULL CHECK (episode_number >= 1),
  runtime_minutes INTEGER CHECK (runtime_minutes IS NULL OR runtime_minutes BETWEEN 1 AND 600),
  watched_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, movie_id, season_number, episode_number)
);
CREATE INDEX IF NOT EXISTS idx_watched_episodes_user ON watched_episodes(user_id, watched_at DESC);

-- Hours per user. Films: runtime of every rated film. Series: if the user has logged
-- episodes, the sum of those episodes' runtimes; otherwise (rated but never tracked)
-- the old whole-show estimate. Column order is fixed so OR REPLACE keeps working;
-- new columns go at the end.
CREATE OR REPLACE VIEW user_watch_stats AS
WITH films AS (
  SELECT r.user_id, COALESCE(m.runtime_minutes, 0)::numeric / 60 AS hours
  FROM ratings r JOIN movies m ON m.id = r.movie_id
  WHERE COALESCE(m.media_type, 'movie') = 'movie'
),
logged AS (
  SELECT e.user_id, e.movie_id, COUNT(*)::int AS episodes,
    SUM(COALESCE(e.runtime_minutes, m.episode_run_time, 45))::numeric / 60 AS hours
  FROM watched_episodes e JOIN movies m ON m.id = e.movie_id
  GROUP BY e.user_id, e.movie_id
),
rated_series AS (
  SELECT r.user_id, r.movie_id FROM ratings r JOIN movies m ON m.id = r.movie_id WHERE m.media_type = 'tv'
),
shows AS (
  SELECT COALESCE(l.user_id, rs.user_id) AS user_id,
    COALESCE(l.hours, (COALESCE(m.episode_run_time, 45) * COALESCE(m.number_of_episodes, 1))::numeric / 60) AS hours,
    COALESCE(l.episodes, 0) AS episodes
  FROM rated_series rs
  FULL JOIN logged l ON l.user_id = rs.user_id AND l.movie_id = rs.movie_id
  JOIN movies m ON m.id = COALESCE(l.movie_id, rs.movie_id)
),
people AS (SELECT user_id FROM films UNION SELECT user_id FROM shows)
SELECT
  p.user_id,
  ROUND(COALESCE((SELECT SUM(f.hours) FROM films f WHERE f.user_id = p.user_id), 0), 1) AS movie_hours,
  ROUND(COALESCE((SELECT SUM(s.hours) FROM shows s WHERE s.user_id = p.user_id), 0), 1) AS series_hours,
  (SELECT COUNT(*) FROM films f WHERE f.user_id = p.user_id)::integer AS movie_count,
  (SELECT COUNT(*) FROM shows s WHERE s.user_id = p.user_id)::integer AS series_count,
  COALESCE((SELECT SUM(s.episodes) FROM shows s WHERE s.user_id = p.user_id), 0)::integer AS episode_count
FROM people p;

CREATE OR REPLACE FUNCTION get_favorite_genre(p_user_id UUID)
RETURNS TEXT
LANGUAGE sql STABLE
AS $$
  -- Alias must not be "genre": movies has a genre column, and GROUP BY would bind to it.
  SELECT genre_name
  FROM (
    SELECT g.genre_name, COUNT(*) AS cnt
    FROM ratings r
    JOIN movies m ON m.id = r.movie_id
    CROSS JOIN LATERAL unnest(m.genres) AS g(genre_name)
    WHERE r.user_id = p_user_id
    GROUP BY g.genre_name
    ORDER BY cnt DESC, g.genre_name ASC
    LIMIT 1
  ) t;
$$;
