-- Password reset (FR-03): a reset link is looked up by the SHA-256 hash of its
-- token, so token_hash gets a unique index (fast lookup, and two tokens can
-- never share a hash). The table itself already matches the data dictionary
-- (T05: token_id, user_id, token_hash, expires_at, used_at, created_at), so
-- no columns change. Idempotent; schema app only.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_token_hash_key
  ON app.password_reset_tokens (token_hash);

COMMIT;
