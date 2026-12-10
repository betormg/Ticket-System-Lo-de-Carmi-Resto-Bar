-- =====================================================================
-- Lo de Carmi · Migración: pedidos de delivery y pedidos desde la web
--
-- Requiere 20261210_mesas_cocina_pagos.sql aplicada antes.
-- ADITIVA: agrega columnas y funciones nuevas. Reemplaza web_menu_hoy (misma
-- forma de respuesta, solo suma el id de cada guarnición) y cancel_order
-- (mismo comportamiento, corrige la devolución de stock cuando un pedido tiene
-- el mismo plato en dos líneas).
-- Es seguro correrla dos veces.
-- =====================================================================

-- 1) Columnas nuevas ---------------------------------------------------

alter table public.orders
  add column if not exists source           text not null default 'local',  -- 'local' (personal) o 'web' (landing)
  add column if not exists delivery_address text,                           -- dirección de entrega
  add column if not exists dispatched_at    timestamptz,                    -- salió con el repartidor
  add column if not exists delivered_at     timestamptz;                    -- lo recibió / retiró el cliente

do $$ begin
  alter table public.orders add constraint orders_source_check check (source in ('local', 'web'));
exception when duplicate_object then null; end $$;

create index if not exists orders_web_reciente_idx on public.orders (created_at) where source = 'web';

-- 2) Crear pedido de cliente (delivery o para retirar) -------------------
-- La usan la web (sin sesión) y el personal (con sesión, apartado Delivery).
-- p_entrega: 'delivery' o 'retiro'.
-- p_items: [{ "item_id": "...", "qty": 1, "guarnicion_id": "..."(opcional) }]
-- El precio sale de la base, nunca del navegador. Desde la web solo se puede
-- pedir lo que está publicado (show_on_web) y con stock cargado hoy, con
-- límites para evitar abusos.
-- Devuelve: { ticket_no, total }

create or replace function public.crear_pedido_cliente(
  p_nombre text, p_telefono text, p_entrega text, p_direccion text, p_notas text, p_items jsonb
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_web boolean := auth.uid() is null;
  v_nombre text := left(trim(coalesce(p_nombre, '')), 60);
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '[^0-9+]', '', 'g');
  v_dir text := left(nullif(trim(coalesce(p_direccion, '')), ''), 200);
  v_notas text := left(nullif(trim(coalesce(p_notas, '')), ''), 300);
  v_order orders; v_ticket int; v_row jsonb;
  v_price int; v_qty int; v_total int := 0; v_lineas int;
  v_gname text; v_gprice int;
begin
  if p_entrega not in ('delivery', 'retiro') then raise exception 'Tipo de entrega inválido'; end if;
  if length(v_nombre) < 2 then raise exception 'Falta el nombre'; end if;
  if length(regexp_replace(v_tel, '\D', '', 'g')) not between 6 and 15 then raise exception 'Teléfono inválido'; end if;
  if p_entrega = 'delivery' and v_dir is null then raise exception 'Falta la dirección'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'El pedido está vacío'; end if;
  v_lineas := jsonb_array_length(p_items);
  if v_lineas = 0 then raise exception 'El pedido está vacío'; end if;

  if v_web then
    if v_lineas > 10 then raise exception 'Demasiados ítems'; end if;
    -- Límites anti abuso: por teléfono y en total.
    if (select count(*) from orders
         where source = 'web' and customer_phone = v_tel
           and created_at > now() - interval '15 minutes') >= 3 then
      raise exception 'Demasiados pedidos seguidos';
    end if;
    if (select count(*) from orders
         where source = 'web' and created_at > now() - interval '10 minutes') >= 40 then
      raise exception 'Demasiados pedidos seguidos';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('ticket_' || v_today::text));
  select coalesce(max(ticket_no), 0) + 1 into v_ticket from orders where order_date = v_today;

  insert into orders(order_date, ticket_no, channel, payment_method, notes, source,
                     customer_name, customer_phone, delivery_address)
  values (v_today, v_ticket, case when p_entrega = 'delivery' then 'delivery' else 'vianda' end,
          'pendiente', v_notas, case when v_web then 'web' else 'local' end,
          v_nombre, v_tel, case when p_entrega = 'delivery' then v_dir end)
  returning * into v_order;

  for v_row in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_row->>'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 50 then raise exception 'Cantidad inválida'; end if;
    if v_web and v_qty > 10 then raise exception 'Cantidad inválida'; end if;

    v_price := null;
    select price into v_price from menu_items
     where id = (v_row->>'item_id')::uuid and active and kind <> 'guarnicion'
       and (not v_web or show_on_web);
    if v_price is null then raise exception 'Plato inexistente o inactivo'; end if;

    v_gname := null; v_gprice := 0;
    if nullif(v_row->>'guarnicion_id', '') is not null then
      select g.name, g.price into v_gname, v_gprice
        from menu_items g
        join daily_stock ds on ds.item_id = g.id and ds.stock_date = v_today and ds.qty_initial > 0
       where g.id = (v_row->>'guarnicion_id')::uuid and g.active and g.kind = 'guarnicion'
         and (not v_web or g.show_on_web);
      if v_gname is null then raise exception 'Guarnición no disponible hoy'; end if;
      v_price := v_price + v_gprice;
    end if;

    update daily_stock set qty_sold = qty_sold + v_qty
     where stock_date = v_today and item_id = (v_row->>'item_id')::uuid
       and qty_sold + v_qty <= qty_initial;
    if not found then raise exception 'Sin stock suficiente'; end if;

    insert into order_items(order_id, item_id, qty, unit_price, guarnicion)
    values (v_order.id, (v_row->>'item_id')::uuid, v_qty, v_price, v_gname);
    v_total := v_total + v_price * v_qty;
  end loop;

  update orders set total = v_total where id = v_order.id;
  return jsonb_build_object('ticket_no', v_ticket, 'total', v_total);
end $$;

-- 3) Estado de un pedido web (para que el cliente lo siga desde la landing) ---
-- Solo responde si coinciden número de pedido y teléfono, y solo pedidos de hoy.

create or replace function public.web_estado_pedido(p_ticket int, p_telefono text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
           'ticket_no', o.ticket_no, 'total', o.total,
           'estado', case
             when o.status = 'anulado' then 'anulado'
             when o.delivered_at is not null then 'entregado'
             when o.dispatched_at is not null then 'en_camino'
             when o.status = 'entregado' then 'listo'
             else o.status end,
           'entrega', case when o.channel = 'delivery' then 'delivery' else 'retiro' end)
    from orders o
   where o.order_date = (now() at time zone 'America/Asuncion')::date
     and o.ticket_no = p_ticket
     and o.source = 'web'
     and o.customer_phone = regexp_replace(coalesce(p_telefono, ''), '[^0-9+]', '', 'g')
$$;

-- 4) Menú web: igual que antes, pero cada guarnición trae su id ------------

create or replace function public.web_menu_hoy()
returns table (
  id uuid, name text, category text, kind text,
  description text, image_url text, price int, disponible int,
  guarniciones jsonb          -- [{ "id": "...", "name": "Puré", "price": 0 }, ...]
)
language sql stable security definer set search_path = public
as $$
  with hoy as (
    select (now() at time zone 'America/Asuncion')::date as fecha
  ),
  guarn as (
    select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'price', g.price) order by g.name), '[]'::jsonb) as lista
      from public.daily_stock d
      join hoy on d.stock_date = hoy.fecha
      join public.menu_items g on g.id = d.item_id
     where d.qty_initial > 0 and g.kind = 'guarnicion' and g.active and g.show_on_web
  )
  select m.id, m.name, m.category, m.kind, m.description, m.image_url, m.price,
         greatest(d.qty_initial - d.qty_sold, 0) as disponible,
         case when m.kind = 'plato' then guarn.lista else '[]'::jsonb end as guarniciones
    from public.daily_stock d
    join hoy on d.stock_date = hoy.fecha
    join public.menu_items m on m.id = d.item_id
   cross join guarn
   where m.active and m.show_on_web and m.kind <> 'guarnicion'
   order by m.kind, m.name;
$$;

-- 5) Anular: devuelve el stock sumando todas las líneas del mismo ítem ------

create or replace function public.cancel_order(p_order_id uuid)
returns public.orders
language plpgsql set search_path = public
as $$
declare v_order orders;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v_order.status = 'anulado' then raise exception 'El pedido ya estaba anulado'; end if;

  update daily_stock ds
     set qty_sold = greatest(ds.qty_sold - oi.qty, 0)
    from (select item_id, sum(qty) as qty from order_items
           where order_id = p_order_id group by item_id) oi
   where ds.item_id = oi.item_id
     and ds.stock_date = v_order.order_date;

  update orders set status = 'anulado' where id = p_order_id returning * into v_order;
  return v_order;
end $$;

-- 6) Permisos --------------------------------------------------------------

revoke all on function public.crear_pedido_cliente(text, text, text, text, text, jsonb) from public;
revoke all on function public.web_estado_pedido(int, text)                            from public;
revoke all on function public.web_menu_hoy()                                          from public;
revoke all on function public.cancel_order(uuid)                                      from public, anon;
grant execute on function public.crear_pedido_cliente(text, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.web_estado_pedido(int, text)                            to anon, authenticated;
grant execute on function public.web_menu_hoy()                                          to anon, authenticated;
grant execute on function public.cancel_order(uuid)                                      to authenticated;
