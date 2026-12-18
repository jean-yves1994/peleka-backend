-- Shared customer + Dispatch access.
-- Safe to run after the has_dispatch_access column has been created.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS has_dispatch_access BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_users_dispatch_access
  ON public.users (has_dispatch_access)
  WHERE has_dispatch_access = TRUE AND deleted_at IS NULL;
