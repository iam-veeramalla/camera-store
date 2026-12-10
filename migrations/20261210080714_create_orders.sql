-- Orders belong to the signed-in user who placed them. Row level security keeps
-- every user to their own rows; signed-out visitors get no access at all.
create table public.orders (
  id         bigint generated always as identity primary key,
  owner_id   text not null default auth.uid() references auth."user"(id) on delete cascade,
  full_name  text not null,
  total      numeric(10,2) not null default 0 check (total >= 0),
  status     text not null default 'placed' check (status in ('placed', 'shipped', 'delivered', 'cancelled')),
  created_at timestamptz not null default now()
);

create index orders_owner_idx on public.orders (owner_id);

alter table public.orders enable row level security;

create policy "orders_select_own" on public.orders for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "orders_insert_own" on public.orders for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "orders_update_own" on public.orders for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "orders_delete_own" on public.orders for delete to authenticated
  using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.orders to authenticated;

-- One row per camera in an order. Owner is copied onto the line so each policy
-- stays a single indexed comparison instead of a join back to orders.
create table public.order_items (
  id           bigint generated always as identity primary key,
  order_id     bigint not null references public.orders(id) on delete cascade,
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  product_id   bigint not null references public.products(id),
  product_name text not null,
  unit_price   numeric(10,2) not null check (unit_price >= 0),
  quantity     integer not null check (quantity > 0)
);

create index order_items_owner_idx on public.order_items (owner_id);
create index order_items_order_idx on public.order_items (order_id);

alter table public.order_items enable row level security;

create policy "order_items_select_own" on public.order_items for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "order_items_insert_own" on public.order_items for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "order_items_update_own" on public.order_items for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "order_items_delete_own" on public.order_items for delete to authenticated
  using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.order_items to authenticated;
