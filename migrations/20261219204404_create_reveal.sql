-- create_secret y reveal_secret: versión mínima para que la página funcione.
-- Provisoria: la Fase 2 agrega los CHECK de la §5, storage_usage y fija las firmas.
-- Los topes del modo anónimo (lecturas, TTL, tamaño) los valida hoy el SSR.

create extension if not exists pgcrypto schema extensions;

-- ID de 128 bits en base64url (22 caracteres), generado en la base (§5, phase0-findings §0.4).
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

-- Consumo atómico (§4.3): el UPDATE toma el lock de fila; la última lectura borra la fila.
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
