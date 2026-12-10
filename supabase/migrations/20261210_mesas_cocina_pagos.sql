-- =====================================================================
-- Lo de Carmi · Migración: mesas, guarnición por plato, cobros divididos
--
-- 100% ADITIVA: solo agrega columnas, una tabla y dos funciones nuevas.
-- No toca create_order, cancel_order, set_daily_stock ni web_menu_hoy,
-- así que la versión actual de la app y la web siguen funcionando igual.
--
-- Cómo aplicarla: Supabase > SQL Editor > pegar todo y ejecutar.
-- Es seguro correrla dos veces (usa IF NOT EXISTS / OR REPLACE).
-- =====================================================================

-- 1) Columnas nuevas ---------------------------------------------------

alter table public.orders
  add column if not exists table_name   text,          -- "Mesa 4", "Barra", "Delivery"…
  add column if not exists paid_at      timestamptz,   -- null = cuenta abierta (sin cobrar del todo)
  add column if not exists invoice_no   text,          -- N° de factura del talonario / e-Kuatia
  add column if not exists customer_ruc text,
  add column if not exists customer_razon text;

alter table public.order_items
  add column if not exists guarnicion text;            -- nombre de la guarnición elegida con el plato

-- Pedidos viejos que ya se cobraron al crearse: los marcamos como cobrados
-- para que no aparezcan como cuentas abiertas en la nueva Caja.
update public.orders
   set paid_at = created_at
 where paid_at is null
   and status <> 'anulado'
   and payment_method in ('efectivo', 'transferencia', 'tarjeta');

create index if not exists orders_abiertas_idx
  on public.orders (order_date) where paid_at is null and status <> 'anulado';

-- 2) Cobros (un pedido puede pagarse con varios métodos) ----------------

create table if not exists public.order_payments (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders (id) on delete cascade,
  method     text not null check (method in ('efectivo', 'transferencia', 'tarjeta')),
  amount     integer not null check (amount > 0),   -- Gs que se aplicaron a este pedido
  received   integer,                               -- efectivo recibido (solo efectivo)
  change     integer not null default 0,            -- vuelto entregado
  created_at timestamptz not null default now()
);
create index if not exists order_payments_order_idx on public.order_payments (order_id);

alter table public.order_payments enable row level security;
drop policy if exists "staff_all" on public.order_payments;
create policy "staff_all" on public.order_payments for all to authenticated using (true) with check (true);
grant all on public.order_payments to authenticated;

-- 3) Crear pedido de mesa ------------------------------------------------
-- Igual que create_order, pero: guarda la mesa, toma la guarnición elegida
-- (con su recargo) y deja el pedido sin cobrar. p_items:
--   [{ "item_id": "...", "qty": 1, "guarnicion_id": "..."(opcional) }, ...]

create or replace function public.create_order_mesa(
  p_table text, p_notes text, p_items jsonb
)
returns public.orders
language plpgsql set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_order orders; v_ticket int; v_row jsonb; v_channel text;
  v_price int; v_qty int; v_total int := 0;
  v_gname text; v_gprice int;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  if p_table is null or length(trim(p_table)) = 0 then raise exception 'Falta la mesa'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'El pedido está vacío'; end if;

  v_channel := case lower(trim(p_table))
                 when 'delivery' then 'delivery'
                 when 'vianda'   then 'vianda'
                 else 'local' end;

  perform pg_advisory_xact_lock(hashtext('ticket_' || v_today::text));
  select coalesce(max(ticket_no), 0) + 1 into v_ticket
    from orders where order_date = v_today;

  insert into orders(order_date, ticket_no, channel, payment_method, notes, table_name)
  values (v_today, v_ticket, v_channel, 'pendiente', nullif(trim(p_notes), ''), trim(p_table))
  returning * into v_order;

  for v_row in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_row->>'qty')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida'; end if;

    v_price := null;
    select price into v_price from menu_items
     where id = (v_row->>'item_id')::uuid and active and kind <> 'guarnicion';
    if v_price is null then raise exception 'Plato inexistente o inactivo'; end if;

    v_gname := null; v_gprice := 0;
    if nullif(v_row->>'guarnicion_id', '') is not null then
      select g.name, g.price into v_gname, v_gprice
        from menu_items g
        join daily_stock ds on ds.item_id = g.id
                           and ds.stock_date = v_today and ds.qty_initial > 0
       where g.id = (v_row->>'guarnicion_id')::uuid and g.active and g.kind = 'guarnicion';
      if v_gname is null then raise exception 'Guarnición no disponible hoy'; end if;
      v_price := v_price + v_gprice;      -- el recargo se suma al precio del plato
    end if;

    update daily_stock set qty_sold = qty_sold + v_qty
     where stock_date = v_today and item_id = (v_row->>'item_id')::uuid
       and qty_sold + v_qty <= qty_initial;
    if not found then raise exception 'Sin stock suficiente'; end if;

    insert into order_items(order_id, item_id, qty, unit_price, guarnicion)
    values (v_order.id, (v_row->>'item_id')::uuid, v_qty, v_price, v_gname);
    v_total := v_total + v_price * v_qty;
  end loop;

  update orders set total = v_total where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- 4) Registrar un cobro sobre una cuenta (uno o varios pedidos) ----------
-- Reparte el monto entre los pedidos abiertos, del más viejo al más nuevo.
-- Cuando un pedido queda cubierto se marca paid_at y payment_method
-- (el método con mayor monto, para que los Reportes sigan andando).
-- Devuelve: { paid, remaining, change, closed }

create or replace function public.pay_orders(
  p_order_ids uuid[], p_method text, p_amount int, p_received int default null
)
returns jsonb
language plpgsql set search_path = public
as $$
declare
  v_o record; v_left int := p_amount; v_apply int; v_due int;
  v_remaining int; v_change int := 0; v_first boolean := true;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  if p_method not in ('efectivo', 'transferencia', 'tarjeta') then raise exception 'Método de pago inválido'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto inválido'; end if;

  select coalesce(sum(o.total - coalesce((select sum(p.amount) from order_payments p where p.order_id = o.id), 0)), 0)
    into v_remaining
    from orders o
   where o.id = any(p_order_ids) and o.paid_at is null and o.status <> 'anulado';

  if p_amount > v_remaining then raise exception 'El monto supera lo que falta cobrar'; end if;
  if p_method = 'efectivo' and p_received is not null and p_received > p_amount then
    v_change := p_received - p_amount;
  end if;

  for v_o in
    select o.* from orders o
     where o.id = any(p_order_ids) and o.paid_at is null and o.status <> 'anulado'
     order by o.created_at, o.ticket_no
       for update
  loop
    exit when v_left <= 0;
    select v_o.total - coalesce(sum(amount), 0) into v_due
      from order_payments where order_id = v_o.id;
    v_apply := least(v_left, v_due);
    if v_apply > 0 then
      insert into order_payments(order_id, method, amount, received, change)
      values (v_o.id, p_method, v_apply,
              case when p_method = 'efectivo' and v_first then p_received end,
              case when v_first then v_change else 0 end);
      v_first := false;
      v_left := v_left - v_apply;
    end if;
    if v_apply >= v_due then
      update orders
         set paid_at = now(),
             payment_method = (select method from order_payments
                                where order_id = v_o.id
                                group by method order by sum(amount) desc limit 1)
       where id = v_o.id;
    end if;
  end loop;

  return jsonb_build_object(
    'paid', p_amount, 'remaining', v_remaining - p_amount,
    'change', v_change, 'closed', (v_remaining - p_amount) = 0);
end $$;

-- 5) Permisos --------------------------------------------------------------

revoke all on function public.create_order_mesa(text, text, jsonb)       from public, anon;
revoke all on function public.pay_orders(uuid[], text, int, int)         from public, anon;
grant execute on function public.create_order_mesa(text, text, jsonb)    to authenticated;
grant execute on function public.pay_orders(uuid[], text, int, int)      to authenticated;
