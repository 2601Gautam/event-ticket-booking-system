BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.users
  ADD COLUMN session_version integer NOT NULL DEFAULT 0,
  ADD COLUMN reset_digest bytea,
  ADD COLUMN reset_sent_at timestamptz(3),
  ADD COLUMN reset_attempts smallint NOT NULL DEFAULT 0,
  ADD CONSTRAINT users_reset_check CHECK (
    session_version >= 0 AND reset_attempts BETWEEN 0 AND 5 AND
    (reset_digest IS NULL OR (octet_length(reset_digest) = 32 AND reset_sent_at IS NOT NULL))
  ) NOT VALID;
ALTER TABLE public.users VALIDATE CONSTRAINT users_reset_check;
COMMIT;
