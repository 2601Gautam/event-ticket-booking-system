CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL CHECK (btrim(email) <> ''),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE events (
  id uuid PRIMARY KEY,
  code text NOT NULL CHECK (btrim(code) <> ''),
  code_key text COLLATE "C" NOT NULL CHECK (code_key <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  venue text NOT NULL CHECK (btrim(venue) <> ''),
  category text NOT NULL CHECK (btrim(category) <> ''),
  starts_at timestamptz(3) NOT NULL CHECK (isfinite(starts_at)),
  price bigint NOT NULL CHECK (price BETWEEN 0 AND 9007199254740991),
  seats bigint NOT NULL CHECK (seats BETWEEN 0 AND 9007199254740991),
  deleted_at timestamptz(3)
);

CREATE UNIQUE INDEX events_active_code_key ON events (code_key) WHERE deleted_at IS NULL;
CREATE INDEX events_active_start_idx ON events (starts_at, id) WHERE deleted_at IS NULL;

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tickets bigint NOT NULL CHECK (tickets BETWEEN 1 AND 9007199254740991),
  total_price bigint NOT NULL CHECK (total_price BETWEEN 0 AND 9007199254740991),
  booked_at timestamptz(3) NOT NULL CHECK (isfinite(booked_at)),
  status text NOT NULL CHECK (status IN ('confirmed', 'cancelled'))
);

CREATE INDEX bookings_owner_history_idx ON bookings (user_id, booked_at, id);
CREATE INDEX bookings_event_idx ON bookings (event_id);
CREATE INDEX bookings_confirmed_event_idx ON bookings (event_id) WHERE status = 'confirmed';
