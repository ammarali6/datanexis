-- Manual SQL Editor check. Replace only these two UUIDs with IDs for two
-- confirmed users in Supabase Auth > Users, then run the whole script as the
-- SQL Editor owner. All test writes are rolled back at the end.
-- This check does not use or require a service-role key.

begin;

select set_config('datanexis.rls_user_a', '00000000-0000-4000-8000-00000000000a', true);
select set_config('datanexis.rls_user_b', '00000000-0000-4000-8000-00000000000b', true);
select set_config(
    'request.jwt.claims',
    jsonb_build_object(
        'sub', current_setting('datanexis.rls_user_a'),
        'role', 'authenticated',
        'aud', 'authenticated'
    )::text,
    true
);

insert into public.profiles (id, display_name)
values (current_setting('datanexis.rls_user_b')::uuid, 'RLS test user B')
on conflict (id) do nothing;
insert into public.user_preferences (user_id)
values (current_setting('datanexis.rls_user_b')::uuid)
on conflict (user_id) do nothing;
insert into public.drawings (user_id, item_id, symbol, timeframe, data)
values (current_setting('datanexis.rls_user_b')::uuid, 'rls-check-drawing', 'BTC/USDT', '1h', '{"check":true}')
on conflict (user_id, item_id) do nothing;
insert into public.indicator_sets (user_id, item_id, symbol, timeframe, data)
values (current_setting('datanexis.rls_user_b')::uuid, 'rls-check-indicators', 'BTC/USDT', '1h', '{"check":true}')
on conflict (user_id, symbol, timeframe) do nothing;
insert into public.layouts (user_id, item_id, name, data)
values (current_setting('datanexis.rls_user_b')::uuid, 'rls-check-layout', 'RLS test', '{"check":true}')
on conflict (user_id, item_id) do nothing;
insert into public.watchlist (user_id, item_id, symbol, data)
values (current_setting('datanexis.rls_user_b')::uuid, 'rls-check-watchlist', 'BTC/USDT', '{"check":true}')
on conflict (user_id, symbol) do nothing;
insert into public.notes (user_id, item_id, symbol, timeframe, text, data)
values (current_setting('datanexis.rls_user_b')::uuid, 'rls-check-note', 'BTC/USDT', '1h', 'RLS test', '{"check":true}')
on conflict (user_id, item_id) do nothing;

set local role authenticated;

-- Each visible-row count must be zero. UPDATE and DELETE should affect 0 rows.
select count(*) as user_b_profiles_visible from public.profiles
where id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_preferences_visible from public.user_preferences
where user_id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_drawings_visible from public.drawings
where user_id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_indicator_sets_visible from public.indicator_sets
where user_id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_layouts_visible from public.layouts
where user_id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_watchlist_visible from public.watchlist
where user_id = current_setting('datanexis.rls_user_b')::uuid;
select count(*) as user_b_notes_visible from public.notes
where user_id = current_setting('datanexis.rls_user_b')::uuid;

update public.profiles set display_name = 'changed by A'
where id = current_setting('datanexis.rls_user_b')::uuid;
update public.user_preferences set default_symbol = 'ETH/USDT'
where user_id = current_setting('datanexis.rls_user_b')::uuid;
update public.drawings set data = '{"changed":true}'
where user_id = current_setting('datanexis.rls_user_b')::uuid;
update public.indicator_sets set data = '{"changed":true}'
where user_id = current_setting('datanexis.rls_user_b')::uuid;
update public.layouts set data = '{"changed":true}'
where user_id = current_setting('datanexis.rls_user_b')::uuid;
update public.watchlist set data = '{"changed":true}'
where user_id = current_setting('datanexis.rls_user_b')::uuid;
update public.notes set text = 'changed by A'
where user_id = current_setting('datanexis.rls_user_b')::uuid;

delete from public.profiles where id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.user_preferences where user_id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.drawings where user_id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.indicator_sets where user_id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.layouts where user_id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.watchlist where user_id = current_setting('datanexis.rls_user_b')::uuid;
delete from public.notes where user_id = current_setting('datanexis.rls_user_b')::uuid;

reset role;
rollback;
