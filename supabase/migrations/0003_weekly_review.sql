begin;

create extension if not exists pg_cron with schema pg_catalog;

-- OAuth clients use the Edge Function. Direct Tracker access is for app sessions.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'goals', 'goal_logs', 'training_plans', 'training_plan_items', 'workout_sessions', 'workout_sets',
    'meal_plans', 'meal_plan_items', 'meal_logs', 'weekly_reviews', 'agent_tokens'
  ] loop
    execute format('drop policy if exists tracker_app_session_only on public.%I', table_name);
    execute format(
      'create policy tracker_app_session_only on public.%I as restrictive for all to authenticated
       using ((select auth.jwt() ->> %L) is null) with check ((select auth.jwt() ->> %L) is null)',
      table_name, 'client_id', 'client_id'
    );
  end loop;
end;
$$;

drop policy if exists tracker_meal_photos_app_session_only on storage.objects;
create policy tracker_meal_photos_app_session_only on storage.objects
  as restrictive for all to authenticated
  using (bucket_id <> 'meal-photos' or (select auth.jwt() ->> 'client_id') is null)
  with check (bucket_id <> 'meal-photos' or (select auth.jwt() ->> 'client_id') is null);

-- Compound writes run in a transaction. Only the Edge Function passes a user ID.
create or replace function public.tracker_agent_log_goal(
  p_user_id uuid, p_goal_id uuid, p_period_key text, p_count integer
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  log_id uuid;
begin
  perform 1 from public.goals where user_id = p_user_id and id = p_goal_id and active for share;
  if not found then raise no_data_found; end if;

  insert into public.goal_logs as logs (user_id, goal_id, period_key, count)
  values (p_user_id, p_goal_id, p_period_key, p_count)
  on conflict (goal_id, period_key) do update set count = excluded.count
  where logs.user_id = p_user_id
  returning id into log_id;
  if not found then raise no_data_found; end if;
  return log_id;
end;
$$;

create or replace function public.tracker_agent_log_workout(
  p_user_id uuid, p_performed_on date, p_plan_id uuid, p_notes text, p_sets jsonb
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  session_id uuid;
  planned_week date := date_trunc('week', p_performed_on::timestamp)::date;
  linked_plan uuid;
begin
  if p_plan_id is null then
    select id into linked_plan from public.training_plans
    where user_id = p_user_id and week_start = planned_week and status = 'active' for key share;
  else
    select id into strict linked_plan from public.training_plans
    where user_id = p_user_id and week_start = planned_week and id = p_plan_id for key share;
  end if;

  insert into public.workout_sessions (user_id, performed_on, plan_id, day_of_week, notes, source)
  values (p_user_id, p_performed_on, linked_plan, extract(isodow from p_performed_on), p_notes, 'agent')
  returning id into session_id;

  insert into public.workout_sets (user_id, session_id, exercise, set_number, reps, weight_kg, rpe, notes)
  select p_user_id, session_id, s.exercise, s.set_number, s.reps, s.weight_kg, s.rpe, s.notes
  from jsonb_to_recordset(p_sets) as s(
    exercise text, set_number int, reps int, weight_kg numeric, rpe numeric, notes text
  );
  return session_id;
end;
$$;

create or replace function public.tracker_agent_save_plan(
  p_user_id uuid, p_kind text, p_week_start date, p_plan jsonb,
  p_check_expected boolean, p_expected_plan_id uuid
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  active_id uuid;
  new_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(
    'tracker-plan/' || p_user_id || '/' || p_kind || '/' || to_char(p_week_start, 'YYYY-MM-DD'), 0
  ));
  if p_kind = 'training' then
    select id into active_id from public.training_plans
    where user_id = p_user_id and week_start = p_week_start and status = 'active' for update;
  elsif p_kind = 'meals' then
    select id into active_id from public.meal_plans
    where user_id = p_user_id and week_start = p_week_start and status = 'active' for update;
  else
    raise invalid_parameter_value;
  end if;

  if p_check_expected and active_id is distinct from p_expected_plan_id then
    raise serialization_failure;
  end if;

  if p_kind = 'training' then
    update public.training_plans set status = 'archived'
    where user_id = p_user_id and id = active_id;
    insert into public.training_plans (user_id, week_start, title, notes, created_by)
    values (p_user_id, p_week_start, p_plan->>'title', p_plan->>'notes', 'agent')
    returning id into new_id;

    insert into public.training_plan_items
      (user_id, plan_id, day_of_week, exercise, sets, reps, target_weight_kg, notes, sort)
    select p_user_id, new_id, (item->>'day_of_week')::int, item->>'exercise', (item->>'sets')::int,
      item->>'reps', (item->>'target_weight_kg')::numeric, item->>'notes',
      coalesce((item->>'sort')::int, position::int - 1)
    from jsonb_array_elements(p_plan->'items') with ordinality as items(item, position);
  else
    update public.meal_plans set status = 'archived'
    where user_id = p_user_id and id = active_id;
    insert into public.meal_plans
      (user_id, week_start, title, notes, target_kcal, target_protein_g, target_carbs_g, target_fat_g, created_by)
    values (p_user_id, p_week_start, p_plan->>'title', p_plan->>'notes', (p_plan->>'target_kcal')::int,
      (p_plan->>'target_protein_g')::int, (p_plan->>'target_carbs_g')::int, (p_plan->>'target_fat_g')::int, 'agent')
    returning id into new_id;

    insert into public.meal_plan_items
      (user_id, plan_id, day_of_week, meal_slot, description, kcal, protein_g, carbs_g, fat_g, sort)
    select p_user_id, new_id, (item->>'day_of_week')::int, item->>'meal_slot', item->>'description',
      (item->>'kcal')::int, (item->>'protein_g')::numeric, (item->>'carbs_g')::numeric,
      (item->>'fat_g')::numeric, coalesce((item->>'sort')::int, position::int - 1)
    from jsonb_array_elements(p_plan->'items') with ordinality as items(item, position);
  end if;
  return new_id;
end;
$$;

revoke all on function public.tracker_agent_log_goal(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.tracker_agent_log_workout(uuid, date, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.tracker_agent_save_plan(uuid, text, date, jsonb, boolean, uuid) from public, anon, authenticated;
grant execute on function public.tracker_agent_log_goal(uuid, uuid, text, integer) to service_role;
grant execute on function public.tracker_agent_log_workout(uuid, date, uuid, text, jsonb) to service_role;
grant execute on function public.tracker_agent_save_plan(uuid, text, date, jsonb, boolean, uuid) to service_role;

create or replace function public.weekly_auto_review()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  zone constant text := 'America/Argentina/Buenos_Aires';
  local_now timestamp := statement_timestamp() at time zone zone;
  reviewed_week date := date_trunc('week', local_now - interval '6 days 23 hours')::date;
  next_week date := reviewed_week + 7;
  owner_id uuid;
  review_kind text;
  training public.training_plans%rowtype;
  meals public.meal_plans%rowtype;
  planned_days int;
  completed_days int;
  all_sets_completed boolean;
  logged_days int;
  measured_days int;
  in_range_days int;
  adherence numeric;
  detail jsonb;
  next_id uuid;
  rule text;
begin
  for owner_id in select id from auth.users order by id loop
    foreach review_kind in array array['training', 'meals'] loop
      perform pg_advisory_xact_lock(hashtextextended(
        'tracker-plan/' || owner_id || '/' || review_kind || '/' || to_char(next_week, 'YYYY-MM-DD'), 0
      ));
      if exists (
        select 1 from public.weekly_reviews
        where user_id = owner_id and week_start = reviewed_week and kind = review_kind and reviewed_by = 'auto'
      ) then
        continue;
      end if;
      rule := 'no_source_plan';

      if review_kind = 'training' then
        select * into training from public.training_plans
        where user_id = owner_id and week_start = reviewed_week and status = 'active';
        select count(distinct day_of_week) into planned_days
        from public.training_plan_items where user_id = owner_id and plan_id = training.id;

        select count(distinct s.performed_on) into completed_days
        from public.workout_sessions s
        where s.user_id = owner_id and s.performed_on >= reviewed_week and s.performed_on < next_week
          and exists (
            select 1 from public.training_plan_items i where i.user_id = owner_id and i.plan_id = training.id
              and i.day_of_week = s.performed_on - reviewed_week + 1
          );

        with required_sets as (
          select day_of_week, lower(btrim(exercise)) as exercise, sum(sets) as quantity,
            bool_and(sets is not null and sets > 0) as defined
          from public.training_plan_items where user_id = owner_id and plan_id = training.id
          group by day_of_week, lower(btrim(exercise))
        ), performed_sets as (
          select s.performed_on - reviewed_week + 1 as day_of_week,
            lower(btrim(ws.exercise)) as exercise, count(*) as quantity
          from public.workout_sessions s
          join public.workout_sets ws on ws.session_id = s.id and ws.user_id = owner_id
          where s.user_id = owner_id and s.performed_on >= reviewed_week and s.performed_on < next_week
            and ws.reps > 0
          group by s.performed_on, lower(btrim(ws.exercise))
        )
        select coalesce(bool_and(r.defined and coalesce(p.quantity, 0) >= r.quantity), false)
        into all_sets_completed
        from required_sets r left join performed_sets p using (day_of_week, exercise);
        adherence := completed_days::numeric / nullif(planned_days, 0);

        select id into next_id from public.training_plans
        where user_id = owner_id and week_start = next_week and status = 'active';
        if next_id is not null then
          rule := 'existing_next_plan';
        elsif training.id is not null then
          rule := case
            when adherence >= 0.85 and all_sets_completed then 'increase_weight'
            when adherence < 0.5 then 'reduce_sets'
            else 'copy'
          end;

          -- The app can write its own plan concurrently; keep its winner if it inserts first.
          insert into public.training_plans (user_id, week_start, title, notes, created_by)
          values (owner_id, next_week, training.title, training.notes, 'auto')
          on conflict (user_id, week_start) where status = 'active' do nothing
          returning id into next_id;
          if found then
            insert into public.training_plan_items
              (user_id, plan_id, day_of_week, exercise, sets, reps, target_weight_kg, notes, sort)
            select owner_id, next_id, i.day_of_week, i.exercise,
              case when rule = 'reduce_sets' and i.sets > 1 then i.sets - 1 else i.sets end,
              i.reps,
              case when rule = 'increase_weight'
                then round(i.target_weight_kg * 1.025 * 2) / 2 else i.target_weight_kg end,
              i.notes, i.sort
            from public.training_plan_items i where i.user_id = owner_id and i.plan_id = training.id;
          else
            rule := 'existing_next_plan';
            select id into next_id from public.training_plans
            where user_id = owner_id and week_start = next_week and status = 'active';
          end if;
        end if;
        detail := jsonb_build_object(
          'plan_id', training.id, 'planned_days', planned_days, 'completed_days', completed_days,
          'all_sets_completed', all_sets_completed, 'next_plan_rule', rule
        );
      else
        select * into meals from public.meal_plans
        where user_id = owner_id and week_start = reviewed_week and status = 'active';

        select count(*), count(*) filter (where complete),
          count(*) filter (
            where complete and total between meals.target_kcal * 0.9 and meals.target_kcal * 1.1
          )
        into logged_days, measured_days, in_range_days
        from (
          select sum(kcal) as total, bool_and(kcal is not null) as complete
          from public.meal_logs
          where user_id = owner_id and eaten_at >= (reviewed_week::timestamp at time zone zone)
            and eaten_at < (next_week::timestamp at time zone zone)
          group by (eaten_at at time zone zone)::date
        ) as daily;
        adherence := case when meals.target_kcal > 0 then in_range_days::numeric / 7 end;

        select id into next_id from public.meal_plans
        where user_id = owner_id and week_start = next_week and status = 'active';
        if next_id is not null then
          rule := 'existing_next_plan';
        elsif meals.id is not null then
          rule := 'copy';
          insert into public.meal_plans
            (user_id, week_start, title, notes, target_kcal, target_protein_g, target_carbs_g, target_fat_g, created_by)
          values (owner_id, next_week, meals.title, meals.notes, meals.target_kcal, meals.target_protein_g,
            meals.target_carbs_g, meals.target_fat_g, 'auto')
          on conflict (user_id, week_start) where status = 'active' do nothing
          returning id into next_id;
          if found then
            insert into public.meal_plan_items
              (user_id, plan_id, day_of_week, meal_slot, description, kcal, protein_g, carbs_g, fat_g, sort)
            select owner_id, next_id, i.day_of_week, i.meal_slot, i.description, i.kcal,
              i.protein_g, i.carbs_g, i.fat_g, i.sort
            from public.meal_plan_items i where i.user_id = owner_id and i.plan_id = meals.id;
          else
            rule := 'existing_next_plan';
            select id into next_id from public.meal_plans
            where user_id = owner_id and week_start = next_week and status = 'active';
          end if;
        end if;
        detail := jsonb_build_object(
          'plan_id', meals.id, 'target_kcal', meals.target_kcal, 'total_days', 7, 'logged_days', logged_days,
          'measured_days', measured_days, 'days_within_target', in_range_days, 'next_plan_rule', rule
        );
      end if;

      insert into public.weekly_reviews (user_id, week_start, kind, adherence, summary, next_plan_id, reviewed_by)
      values (owner_id, reviewed_week, review_kind, adherence, detail, next_id, 'auto')
      on conflict (user_id, week_start, kind, reviewed_by) do nothing;
    end loop;
  end loop;
end;
$$;

revoke all on function public.weekly_auto_review() from public, anon, authenticated, service_role;

-- Supabase Cron uses UTC. Monday 02:00 UTC is Sunday 23:00 in Buenos Aires.
select cron.schedule('tracker-weekly-auto-review', '0 2 * * 1', 'select public.weekly_auto_review();');

commit;
