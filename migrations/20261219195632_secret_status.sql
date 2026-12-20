-- secret_status: metadata of an available secret, without ciphertext or iv.
-- Provisional phase 1 signature; phase 2 settles it along with the other functions.
-- No row, expired or no reads left → sqlstate PT410 (the Data API returns it as HTTP 410).
-- stable: callable via GET, and changes nothing.

create function public.secret_status(p_id text)
returns table (reads_left int, expires_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  return query
    select s.reads_left, s.expires_at
    from public.secrets s
    where s.id = p_id and s.reads_left > 0 and s.expires_at > now();
  if not found then
    raise sqlstate 'PT410' using message = 'secret gone';
  end if;
end;
$$;

revoke all on function public.secret_status(text) from public;
grant execute on function public.secret_status(text) to anon, authenticated;
