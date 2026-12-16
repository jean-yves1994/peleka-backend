-- Require a newly-created or administrator-reset Dispatch account to replace its temporary password.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
