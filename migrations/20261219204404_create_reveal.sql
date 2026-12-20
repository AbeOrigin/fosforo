-- create_secret and reveal_secret: minimal version so the web page works.
-- Provisional: phase 2 adds the §5 CHECKs and storage_usage, and settles the signatures.
-- Anonymous-mode limits (reads, TTL, size) are validated by the SSR for now.

create extension if not exists pgcrypto schema extensions;

-- 128-bit ID in base64url (22 characters), generated in the database (§5, phase0-findings §0.4).
create function public.create_secret(p_ciphertext text, p_iv text, p_reads int, p_ttl_seconds int)
returns text
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
begin
  insert into public.secrets (id, ciphertext, iv, reads_left, expires_at)
  values (v_id, decode(p_ciphertext, 'base64'), decode(p_iv, 'base64'), p_reads,
          now() + make_interval(secs => p_ttl_seconds));
  return v_id;
end;
$$;

-- Atomic consumption (§4.3): the UPDATE takes the row lock; the last read deletes the row.
create function public.reveal_secret(p_id text)
returns table (ciphertext text, iv text)
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ct bytea; v_iv bytea; v_left int;
begin
  update public.secrets s set reads_left = s.reads_left - 1
  where s.id = p_id and s.reads_left > 0 and s.expires_at > now()
  returning s.ciphertext, s.iv, s.reads_left into v_ct, v_iv, v_left;
  if not found then
    raise sqlstate 'PT410' using message = 'secret gone';
  end if;
  if v_left = 0 then
    delete from public.secrets where id = p_id;
  end if;
  return query select encode(v_ct, 'base64'), encode(v_iv, 'base64');
end;
$$;

revoke all on function public.create_secret(text, text, int, int) from public;
revoke all on function public.reveal_secret(text) from public;
grant execute on function public.create_secret(text, text, int, int) to anon, authenticated;
grant execute on function public.reveal_secret(text) to anon, authenticated;
