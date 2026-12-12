-- DATANEXIS Supabase Auth profile and per-user storage.
-- Run in the Supabase SQL Editor as instructed by docs/SUPABASE_SETUP.md.

create table if not exists public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    display_name text check (display_name is null or char_length(display_name) <= 80),
    created_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
    user_id uuid primary key references auth.users (id) on delete cascade,
    theme jsonb not null default '{"canvasTheme":"midnight","candlePreset":"classic"}'::jsonb,
    default_symbol text not null default 'BTC/USDT'
        check (default_symbol in ('BTC/USDT', 'ETH/USDT')),
    default_timeframe text not null default '1h'
        check (default_timeframe in ('5m', '15m', '1h', '4h', '1d')),
    updated_at timestamptz not null default now(),
    constraint user_preferences_theme_size check (
        jsonb_typeof(theme) = 'object' and octet_length(theme::text) <= 32768
    )
);

create table if not exists public.drawings (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    item_id text not null check (char_length(item_id) between 1 and 128),
    symbol text not null check (symbol in ('BTC/USDT', 'ETH/USDT')),
    timeframe text not null check (timeframe in ('5m', '15m', '1h', '4h', '1d')),
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    unique (user_id, item_id),
    constraint drawings_data_size check (
        jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144
    )
);

create table if not exists public.indicator_sets (
    user_id uuid not null references auth.users (id) on delete cascade,
    item_id text not null check (char_length(item_id) between 1 and 128),
    symbol text not null check (symbol in ('BTC/USDT', 'ETH/USDT')),
    timeframe text not null check (timeframe in ('5m', '15m', '1h', '4h', '1d')),
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    primary key (user_id, symbol, timeframe),
    unique (user_id, item_id),
    constraint indicator_sets_data_size check (
        jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144
    )
);

create table if not exists public.layouts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    item_id text not null check (char_length(item_id) between 1 and 128),
    name text not null check (char_length(name) between 1 and 100),
    data jsonb not null default '{}'::jsonb,
    is_default boolean not null default false,
    updated_at timestamptz not null default now(),
    unique (user_id, item_id),
    constraint layouts_data_size check (
        jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144
    )
);

create unique index if not exists layouts_one_default_per_user
    on public.layouts (user_id) where is_default;

create table if not exists public.watchlist (
    user_id uuid not null references auth.users (id) on delete cascade,
    item_id text not null check (char_length(item_id) between 1 and 128),
    symbol text not null check (symbol in ('BTC/USDT', 'ETH/USDT')),
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    primary key (user_id, symbol),
    unique (user_id, item_id),
    constraint watchlist_data_size check (
        jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144
    )
);

create table if not exists public.notes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    item_id text not null check (char_length(item_id) between 1 and 128),
    symbol text check (symbol is null or symbol in ('BTC/USDT', 'ETH/USDT')),
    timeframe text check (timeframe is null or timeframe in ('5m', '15m', '1h', '4h', '1d')),
    ts timestamptz not null default now(),
    text text not null default '' check (char_length(text) <= 12000),
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now(),
    unique (user_id, item_id),
    constraint notes_data_size check (
        jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144
    )
);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, display_name)
    values (
        new.id,
        nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 80), '')
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

revoke all on function public.create_profile_for_new_user() from public;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
    after insert on auth.users
    for each row execute procedure public.create_profile_for_new_user();

drop trigger if exists user_preferences_touch_updated_at on public.user_preferences;
create trigger user_preferences_touch_updated_at before update on public.user_preferences
    for each row execute procedure public.touch_updated_at();
drop trigger if exists drawings_touch_updated_at on public.drawings;
create trigger drawings_touch_updated_at before update on public.drawings
    for each row execute procedure public.touch_updated_at();
drop trigger if exists indicator_sets_touch_updated_at on public.indicator_sets;
create trigger indicator_sets_touch_updated_at before update on public.indicator_sets
    for each row execute procedure public.touch_updated_at();
drop trigger if exists layouts_touch_updated_at on public.layouts;
create trigger layouts_touch_updated_at before update on public.layouts
    for each row execute procedure public.touch_updated_at();
drop trigger if exists watchlist_touch_updated_at on public.watchlist;
create trigger watchlist_touch_updated_at before update on public.watchlist
    for each row execute procedure public.touch_updated_at();
drop trigger if exists notes_touch_updated_at on public.notes;
create trigger notes_touch_updated_at before update on public.notes
    for each row execute procedure public.touch_updated_at();

create index if not exists drawings_user_market_updated_idx
    on public.drawings (user_id, symbol, timeframe, updated_at desc);
create index if not exists indicator_sets_user_updated_idx
    on public.indicator_sets (user_id, updated_at desc);
create index if not exists layouts_user_updated_idx
    on public.layouts (user_id, updated_at desc);
create index if not exists notes_user_ts_idx
    on public.notes (user_id, ts desc);
create index if not exists notes_user_market_idx
    on public.notes (user_id, symbol, timeframe);

alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.drawings enable row level security;
alter table public.indicator_sets enable row level security;
alter table public.layouts enable row level security;
alter table public.watchlist enable row level security;
alter table public.notes enable row level security;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select, insert, update, delete on public.drawings to authenticated;
grant select, insert, update, delete on public.indicator_sets to authenticated;
grant select, insert, update, delete on public.layouts to authenticated;
grant select, insert, update, delete on public.watchlist to authenticated;
grant select, insert, update, delete on public.notes to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated
    using (id = (select auth.uid()));
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated
    with check (id = (select auth.uid()));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
    using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_delete_own on public.profiles for delete to authenticated
    using (id = (select auth.uid()));

drop policy if exists user_preferences_select_own on public.user_preferences;
create policy user_preferences_select_own on public.user_preferences for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists user_preferences_insert_own on public.user_preferences;
create policy user_preferences_insert_own on public.user_preferences for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists user_preferences_update_own on public.user_preferences;
create policy user_preferences_update_own on public.user_preferences for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists user_preferences_delete_own on public.user_preferences;
create policy user_preferences_delete_own on public.user_preferences for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists drawings_select_own on public.drawings;
create policy drawings_select_own on public.drawings for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists drawings_insert_own on public.drawings;
create policy drawings_insert_own on public.drawings for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists drawings_update_own on public.drawings;
create policy drawings_update_own on public.drawings for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists drawings_delete_own on public.drawings;
create policy drawings_delete_own on public.drawings for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists indicator_sets_select_own on public.indicator_sets;
create policy indicator_sets_select_own on public.indicator_sets for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists indicator_sets_insert_own on public.indicator_sets;
create policy indicator_sets_insert_own on public.indicator_sets for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists indicator_sets_update_own on public.indicator_sets;
create policy indicator_sets_update_own on public.indicator_sets for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists indicator_sets_delete_own on public.indicator_sets;
create policy indicator_sets_delete_own on public.indicator_sets for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists layouts_select_own on public.layouts;
create policy layouts_select_own on public.layouts for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists layouts_insert_own on public.layouts;
create policy layouts_insert_own on public.layouts for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists layouts_update_own on public.layouts;
create policy layouts_update_own on public.layouts for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists layouts_delete_own on public.layouts;
create policy layouts_delete_own on public.layouts for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists watchlist_select_own on public.watchlist;
create policy watchlist_select_own on public.watchlist for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists watchlist_insert_own on public.watchlist;
create policy watchlist_insert_own on public.watchlist for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists watchlist_update_own on public.watchlist;
create policy watchlist_update_own on public.watchlist for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists watchlist_delete_own on public.watchlist;
create policy watchlist_delete_own on public.watchlist for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists notes_select_own on public.notes;
create policy notes_select_own on public.notes for select to authenticated
    using (user_id = (select auth.uid()));
drop policy if exists notes_insert_own on public.notes;
create policy notes_insert_own on public.notes for insert to authenticated
    with check (user_id = (select auth.uid()));
drop policy if exists notes_update_own on public.notes;
create policy notes_update_own on public.notes for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists notes_delete_own on public.notes;
create policy notes_delete_own on public.notes for delete to authenticated
    using (user_id = (select auth.uid()));
