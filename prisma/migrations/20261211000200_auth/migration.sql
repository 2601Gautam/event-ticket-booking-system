ALTER TABLE users
  ADD COLUMN password_hash text,
  ADD COLUMN role text NOT NULL DEFAULT 'USER',
  ADD CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN')),
  ADD CONSTRAINT users_password_hash_check CHECK (password_hash IS NULL OR password_hash LIKE '$argon2id$%');
