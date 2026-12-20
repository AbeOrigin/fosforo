-- Secrets table (phase 1: minimal columns).
-- The CHECKs from spec §5 arrive in phase 2 with their own migration.
-- No grants: neither anon nor authenticated read the table; everything goes through SECURITY DEFINER functions.

create table public.secrets (
  id          text primary key,
  owner_id    text,
  ciphertext  bytea not null,
  iv          bytea not null,
  reads_left  int not null,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create index secrets_expires_at_idx on public.secrets (expires_at);
create index secrets_owner_idx on public.secrets (owner_id) where owner_id is not null;
