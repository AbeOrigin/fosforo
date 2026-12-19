-- Tabla de secretos (Fase 1: columnas mínimas).
-- Los CHECK de la §5 del spec llegan en la Fase 2 con su propia migración.
-- Sin grants: ni anon ni authenticated leen la tabla; todo pasa por funciones SECURITY DEFINER.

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
