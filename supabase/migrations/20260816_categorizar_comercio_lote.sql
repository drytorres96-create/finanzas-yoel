-- Categorizar un comercio entero de una vez.
--
-- `registrar_correccion` resuelve UNA transacción y suma UNA confirmación. Con
-- 309 compras sin categoría eso son 309 decisiones para aprender lo mismo:
-- que Amazon es Amazon. Esta función recibe todas las transacciones de un
-- comercio y las cierra juntas, con una sola regla.
--
-- Tres cuidados que no son negociables:
--  1. Solo toca lo que sigue en el cajón de comercio sin categoría. Nunca
--     reescribe algo ya confirmado ni algo que otra regla clasificó bien.
--  2. El barrido posterior también se limita a ese cajón. Sin eso, un patrón
--     como "amazon" se llevaría por delante los 226 reembolsos de Amazon, que
--     son otra cosa.
--  3. El umbral de promoción sigue siendo el mismo (3). Un comercio con 94
--     compras se vuelve regla fija al instante; uno con una sola compra queda
--     provisional, igual que si se hubiera corregido a mano.

create or replace function public.categorizar_comercio_lote(
  p_owner           uuid,
  p_transaction_ids uuid[],
  p_type            text,
  p_subtype         text,
  p_etiqueta        text,
  p_texto_usuario   text,
  p_contraparte     text,
  p_patron          text,
  p_recurrente      boolean
)
returns table (
  regla_id     uuid,
  actualizadas int,
  hits         int,
  promovida    boolean,
  ya_activa    boolean,
  aplicadas    int,
  faltan       int
)
language plpgsql
set search_path to ''
as $function$
declare
  v_regla   public.rules%rowtype;
  v_dir     text;
  v_montos  numeric(14,2)[];
  v_n       int;
  v_min     numeric(14,2);
  v_max     numeric(14,2);
  v_patron  text;
  v_promov  boolean := false;
  v_yaact   boolean := false;
  v_aplic   int := 0;
  v_act     int := 0;
  v_umbral  int := public.umbral_promocion();
begin
  if p_subtype is null or btrim(p_subtype) = '' then
    raise exception 'falta el subtipo';
  end if;

  -- Se relee todo del servidor. Lo que mande el navegador no decide nada.
  select array_agg(t.amount),
         count(*)::int,
         case when count(distinct t.direction) = 1 then min(t.direction) end
    into v_montos, v_n, v_dir
  from public.transactions t
  join public.classifications cl on cl.transaction_id = t.id
  where t.owner_id = p_owner
    and cl.owner_id = p_owner
    and t.id = any(p_transaction_ids)
    and cl.confirmed_by_user = false
    and cl.subtype in ('comercio', 'comercio_sin_categoria');

  if coalesce(v_n, 0) = 0 then
    raise exception 'no queda nada de ese comercio por categorizar';
  end if;

  -- ── La regla del concepto ────────────────────────────────────────────
  select * into v_regla
  from public.rules r
  where r.owner_id = p_owner
    and r.created_by = 'user'
    and r.result_subtype = p_subtype
  limit 1;

  if not found then
    insert into public.rules (
      owner_id, name, description, channel, counterparty_pattern, direction,
      result_type, result_subtype, result_confidence, priority,
      active, created_by, hits, sample_amounts, user_phrasing, notes
    ) values (
      p_owner,
      p_etiqueta,
      'Aprendida categorizando un comercio completo.',
      'merchant',
      nullif(btrim(coalesce(p_patron, '')), ''),
      v_dir,
      p_type, p_subtype, 'high', 1,
      false,
      'user', v_n, (v_montos)[1:200], p_texto_usuario,
      format('Provisional. Necesita %s confirmaciones para activarse.', v_umbral)
    )
    returning * into v_regla;
  else
    v_yaact := v_regla.active;

    -- Dos comercios distintos pueden caer en el mismo concepto ("suscripciones"):
    -- la regla reconoce a los dos, no al último.
    v_patron := case
      when nullif(btrim(coalesce(p_patron, '')), '') is null then v_regla.counterparty_pattern
      when v_regla.counterparty_pattern is null then p_patron
      when v_regla.counterparty_pattern ~ ('(^|\|)' || replace(p_patron, '\', '\\') || '($|\|)')
        then v_regla.counterparty_pattern
      when length(v_regla.counterparty_pattern) > 1800 then v_regla.counterparty_pattern
      else v_regla.counterparty_pattern || '|' || p_patron
    end;

    update public.rules r set
      hits = r.hits + v_n,
      sample_amounts = (r.sample_amounts || v_montos)[1:200],
      counterparty_pattern = v_patron,
      direction = case when r.direction is distinct from v_dir then null else r.direction end,
      user_phrasing = coalesce(p_texto_usuario, r.user_phrasing),
      updated_at = now()
    where r.id = v_regla.id
    returning * into v_regla;
  end if;

  -- ── Promoción ────────────────────────────────────────────────────────
  if v_regla.hits >= v_umbral and not v_regla.active then
    if p_recurrente then
      select greatest(0, round(min(x) * 0.75, 2)), round(max(x) * 1.25, 2)
        into v_min, v_max
      from unnest(v_regla.sample_amounts) x;
    else
      -- Un comercio cobra $6 y $400 el mismo mes. Atarlo a un rango sería
      -- inventarse un límite que no existe.
      v_min := null;
      v_max := null;
    end if;

    update public.rules r set
      active = true,
      amount_min = v_min,
      amount_max = v_max,
      promoted_at = now(),
      version = r.version + 1,
      notes = format('Fija desde %s confirmaciones, categorizando por comercio.', r.hits)
    where r.id = v_regla.id
    returning * into v_regla;

    v_promov := true;

    -- Barrido: lo que quede en el mismo cajón y case con el patrón.
    with candidatas as (
      select cl.id
      from public.classifications cl
      join public.transactions t on t.id = cl.transaction_id
      where cl.owner_id = p_owner
        and cl.confirmed_by_user = false
        and cl.subtype in ('comercio', 'comercio_sin_categoria')
        and not (t.id = any(p_transaction_ids))
        and (v_regla.direction is null or t.direction = v_regla.direction)
        and v_regla.counterparty_pattern is not null
        and (t.raw_description ~* v_regla.counterparty_pattern
             or coalesce(t.merchant, '') ~* v_regla.counterparty_pattern)
        and (v_min is null or t.amount between v_min and v_max)
    )
    update public.classifications cl set
      type = v_regla.result_type,
      subtype = v_regla.result_subtype,
      counterparty = coalesce(v_regla.counterparty_pattern, cl.counterparty),
      confidence = 'high',
      rule_id = v_regla.id,
      rationale = format('Regla de comercio aprendida de tus categorías: "%s".', v_regla.name)
    from candidatas c
    where cl.id = c.id;

    get diagnostics v_aplic = row_count;
  end if;

  -- ── El comercio que Yoel acaba de categorizar queda cerrado ──────────
  update public.classifications cl set
    type = p_type,
    subtype = p_subtype,
    counterparty = coalesce(p_contraparte, cl.counterparty),
    confidence = 'high',
    confirmed_by_user = true,
    confirmed_at = now(),
    rule_id = v_regla.id,
    rationale = format('Categorizado por comercio: "%s".', coalesce(p_texto_usuario, p_etiqueta))
  from public.transactions t
  where cl.transaction_id = t.id
    and cl.owner_id = p_owner
    and t.owner_id = p_owner
    and t.id = any(p_transaction_ids)
    and cl.confirmed_by_user = false
    and cl.subtype in ('comercio', 'comercio_sin_categoria');

  get diagnostics v_act = row_count;

  return query select
    v_regla.id, v_act, v_regla.hits, v_promov, v_yaact, v_aplic,
    greatest(0, v_umbral - v_regla.hits);
end;
$function$;
