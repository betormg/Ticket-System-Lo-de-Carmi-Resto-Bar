-- =====================================================================
-- Lo de Carmi · Migración: pedidos para llevar cargados en el mostrador
--
-- Requiere 20261210b_delivery_web.sql. Solo reemplaza crear_pedido_cliente
-- (misma firma): cuando lo carga el personal y es para llevar, el nombre y el
-- teléfono pasan a ser opcionales. Para la web y para delivery no cambia nada.
-- =====================================================================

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
  -- Desde la web nombre y teléfono son obligatorios. El personal puede cargar un
  -- pedido para llevar de alguien que está en el mostrador sin pedirle el teléfono.
  if (v_web or p_entrega = 'delivery') and length(v_nombre) < 2 then raise exception 'Falta el nombre'; end if;
  if (v_web or p_entrega = 'delivery' or v_tel <> '')
     and length(regexp_replace(v_tel, '\D', '', 'g')) not between 6 and 15 then raise exception 'Teléfono inválido'; end if;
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
          nullif(v_nombre, ''), nullif(v_tel, ''), case when p_entrega = 'delivery' then v_dir end)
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

revoke all on function public.crear_pedido_cliente(text, text, text, text, text, jsonb) from public;
grant execute on function public.crear_pedido_cliente(text, text, text, text, text, jsonb) to anon, authenticated;
