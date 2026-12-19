-- secret_status: metadata de un secreto disponible, sin ciphertext ni iv.
-- Firma provisoria de la Fase 1; la Fase 2 la fija junto con el resto de las funciones.
-- Sin fila, vencido o sin lecturas → sqlstate PT410 (la Data API lo devuelve como HTTP 410).
-- stable: se puede llamar por GET, y no cambia nada.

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
