-- =====================================================================
-- PROPOSITION — NON EXÉCUTÉE. À relire puis lancer dans le SQL Editor de Supabase.
-- Journal d'activité du centre de pilotage (branche feat/admin-pilotage).
--
-- 1. Table public.activity_log : un événement par ligne (qui, quoi, sur quoi, quand, détails).
--    Lecture réservée aux administrateurs (RLS : private.is_admin()). Personne ne peut écrire,
--    modifier ou effacer une ligne depuis le site ou l'API : seuls les déclencheurs ci-dessous
--    ajoutent des lignes (journal en ajout seul, donc traçable).
-- 2. Déclencheurs AFTER sur les tables existantes (aucune table existante n'est modifiée) :
--    inscriptions, cartes envoyées, vérifications, suspensions, suppressions de compte,
--    paiements (lancé / réussi / échoué), abonnements offerts, STANDARD gratuits, essais,
--    produits, stands, avis, administrateurs nommés, gestionnaires des clubs.
--    Un déclencheur du journal ne peut JAMAIS faire échouer l'action d'origine
--    (toute erreur est avalée et l'action continue).
-- 3. Temps réel : la table est ajoutée à la publication supabase_realtime. Le temps réel respecte
--    la RLS : seuls les administrateurs reçoivent les nouveaux événements.
-- 4. Reprise de l'existant : inscriptions, paiements réussis, abonnements offerts, STANDARD gratuits,
--    produits, stands et avis déjà en base sont recopiés dans le journal (details.backfill = true).
--
-- Aucune fonction ici ne teste current_user. handle_new_user n'est pas touchée.
-- Le site fonctionne avant ce SQL : l'onglet Historique affiche « bientôt disponible » et le
-- tableau de bord s'actualise toutes les 30 secondes.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Table du journal
-- ---------------------------------------------------------------------
create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  category    text not null check (category in ('compte', 'abonnement', 'paiement', 'moderation', 'catalogue', 'admin')),
  action      text not null,
  summary     text not null,
  actor_id    uuid,
  actor_name  text,
  target_id   uuid,
  target_name text,
  details     jsonb not null default '{}'::jsonb
);

create index if not exists activity_log_created_at_idx on public.activity_log (created_at desc);
create index if not exists activity_log_category_idx on public.activity_log (category, created_at desc);
create index if not exists activity_log_target_idx on public.activity_log (target_id);

alter table public.activity_log enable row level security;

drop policy if exists "Admins read activity log" on public.activity_log;
create policy "Admins read activity log" on public.activity_log
  for select to authenticated
  using ((select private.is_admin()));

-- Journal en lecture seule pour le site : aucune écriture possible par anon ou authenticated.
revoke all on public.activity_log from public, anon, authenticated;
grant select on public.activity_log to authenticated;

-- ---------------------------------------------------------------------
-- 2. Écriture d'un événement (utilisée uniquement par les déclencheurs)
-- ---------------------------------------------------------------------
create or replace function private.log_activity(
  p_category    text,
  p_action      text,
  p_summary     text,
  p_target_id   uuid default null,
  p_target_name text default null,
  p_details     jsonb default '{}'::jsonb,
  p_actor_id    uuid default null
) returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := coalesce(p_actor_id, auth.uid());
  v_name  text;
begin
  if v_actor is not null then
    select nullif(btrim(p.full_name), '') into v_name from public.profiles p where p.id = v_actor;
  end if;
  insert into public.activity_log (category, action, summary, actor_id, actor_name, target_id, target_name, details)
  values (p_category, p_action, left(p_summary, 300), v_actor, coalesce(v_name, case when v_actor is null then 'Système' end),
          p_target_id, left(p_target_name, 160), coalesce(p_details, '{}'::jsonb));
exception when others then
  -- Le journal ne doit jamais bloquer l'action d'origine.
  raise warning 'activity_log: %', sqlerrm;
end;
$$;

revoke all on function private.log_activity(text, text, text, uuid, text, jsonb, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Déclencheurs
-- ---------------------------------------------------------------------

-- 3.1 Comptes (profiles)
create or replace function private.trg_log_profiles()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
begin
  begin
    if tg_op = 'INSERT' then
      v_name := coalesce(nullif(btrim(new.full_name), ''), new.email);
      perform private.log_activity('compte', 'inscription', 'Nouvelle inscription : ' || coalesce(v_name, 'compte sans nom'),
        new.id, v_name, jsonb_build_object('email', new.email, 'type', new.account_type), new.id);
      return new;
    end if;

    if tg_op = 'DELETE' then
      v_name := coalesce(nullif(btrim(old.full_name), ''), old.email);
      perform private.log_activity('admin', 'compte_supprime', 'Compte supprimé : ' || coalesce(v_name, 'compte sans nom'),
        old.id, v_name, jsonb_build_object('email', old.email, 'role', old.role::text));
      return old;
    end if;

    v_name := coalesce(nullif(btrim(new.full_name), ''), new.email);

    if new.is_active is distinct from old.is_active then
      perform private.log_activity('admin',
        case when new.is_active is false then 'suspension' else 'reactivation' end,
        case when new.is_active is false then 'Compte suspendu : ' else 'Compte réactivé : ' end || coalesce(v_name, ''),
        new.id, v_name, '{}'::jsonb);
    end if;

    if new.student_id_url is not null and old.student_id_url is null then
      perform private.log_activity('compte', 'carte_envoyee', 'Carte d''étudiant envoyée : ' || coalesce(v_name, ''),
        new.id, v_name, '{}'::jsonb);
    end if;

    if new.verification_status is distinct from old.verification_status
       and new.verification_status::text in ('approved', 'rejected') then
      perform private.log_activity('moderation',
        case when new.verification_status::text = 'approved' then 'verification_validee' else 'verification_refusee' end,
        case when new.verification_status::text = 'approved' then 'Vérification validée : ' else 'Vérification refusée : ' end || coalesce(v_name, ''),
        new.id, v_name,
        jsonb_build_object('type', new.account_type, 'note', new.verification_note));
    end if;
  exception when others then
    raise warning 'activity_log profiles: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_profiles on public.profiles;
create trigger trg_log_profiles
  after insert or update of is_active, student_id_url, verification_status or delete on public.profiles
  for each row execute function private.trg_log_profiles();

-- 3.2 Paiements d'abonnement (FedaPay)
create or replace function private.trg_log_payments()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
begin
  begin
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_name from public.profiles p where p.id = new.user_id;
    if tg_op = 'INSERT' then
      perform private.log_activity('paiement', 'paiement_lance',
        'Paiement lancé : ' || coalesce(v_name, '') || ' · ' || new.tier::text || ' · ' || new.amount || ' FCFA',
        new.user_id, v_name, jsonb_build_object('tier', new.tier::text, 'amount', new.amount, 'payment_id', new.id), new.user_id);
    elsif new.status is distinct from old.status then
      perform private.log_activity('paiement',
        case when new.status::text = 'paid' then 'paiement_reussi' else 'paiement_echoue' end,
        case when new.status::text = 'paid' then 'Paiement réussi : ' else 'Paiement non abouti : ' end
          || coalesce(v_name, '') || ' · ' || new.tier::text || ' · ' || new.amount || ' FCFA',
        new.user_id, v_name,
        jsonb_build_object('tier', new.tier::text, 'amount', new.amount, 'status', new.status::text,
                           'payment_id', new.id, 'transaction', new.fedapay_transaction_id));
    end if;
  exception when others then
    raise warning 'activity_log payments: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_payments on public.subscription_payments;
create trigger trg_log_payments
  after insert or update of status on public.subscription_payments
  for each row execute function private.trg_log_payments();

-- 3.3 Abonnements offerts par un administrateur
create or replace function private.trg_log_grants()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
begin
  begin
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_name from public.profiles p where p.id = new.user_id;
    perform private.log_activity('admin', 'abonnement_offert',
      'Abonnement offert : ' || coalesce(v_name, '') || ' · ' || new.tier::text || ' · ' || new.days || ' jours',
      new.user_id, v_name,
      jsonb_build_object('tier', new.tier::text, 'days', new.days, 'note', new.note,
                         'previous_tier', new.previous_tier::text, 'new_expires_at', new.new_expires_at),
      new.admin_id);
  exception when others then
    raise warning 'activity_log grants: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_grants on private.subscription_grants;
create trigger trg_log_grants
  after insert on private.subscription_grants
  for each row execute function private.trg_log_grants();

-- 3.4 STANDARD gratuit activé ou renouvelé
create or replace function private.trg_log_free_standard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
begin
  begin
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_name from public.profiles p where p.id = new.user_id;
    perform private.log_activity('abonnement', 'standard_gratuit',
      'STANDARD gratuit activé : ' || coalesce(v_name, ''),
      new.user_id, v_name, jsonb_build_object('expires_at', new.expires_at), new.user_id);
  exception when others then
    raise warning 'activity_log free standard: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_free_standard on private.free_standard_claims;
create trigger trg_log_free_standard
  after insert on private.free_standard_claims
  for each row execute function private.trg_log_free_standard();

-- 3.5 Essais gratuits
create or replace function private.trg_log_trials()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_name text;
begin
  begin
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_name from public.profiles p where p.id = new.user_id;
    perform private.log_activity('abonnement', 'essai_demarre',
      'Essai gratuit démarré : ' || coalesce(v_name, '') || ' · ' || new.tier::text,
      new.user_id, v_name, jsonb_build_object('tier', new.tier::text, 'ends_at', new.ends_at), new.user_id);
  exception when others then
    raise warning 'activity_log trials: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_trials on private.trial_history;
create trigger trg_log_trials
  after insert on private.trial_history
  for each row execute function private.trg_log_trials();

-- 3.6 Produits, stands et avis
-- Une suppression en cascade (compte supprimé) n'ajoute pas une ligne par produit :
-- seule la suppression du compte est journalisée (pg_trigger_depth() > 1).
create or replace function private.trg_log_catalog()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row   jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_old   jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  v_owner uuid := nullif(v_row ->> 'user_id', '')::uuid;
  v_label text;
  v_owner_name text;
begin
  begin
    if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
      return old;
    end if;
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_owner_name from public.profiles p where p.id = v_owner;

    if tg_table_name = 'products' then
      v_label := v_row ->> 'name';
      if tg_op = 'INSERT' then
        perform private.log_activity('catalogue', 'produit_publie', 'Produit publié : ' || coalesce(v_label, '') || ' (' || coalesce(v_owner_name, '') || ')',
          v_owner, v_owner_name, jsonb_build_object('product_id', v_row ->> 'id', 'name', v_label, 'price', v_row -> 'price'), v_owner);
      elsif tg_op = 'DELETE' then
        perform private.log_activity('catalogue', 'produit_supprime', 'Produit supprimé : ' || coalesce(v_label, '') || ' (' || coalesce(v_owner_name, '') || ')',
          v_owner, v_owner_name, jsonb_build_object('product_id', v_row ->> 'id', 'name', v_label));
      end if;

    elsif tg_table_name = 'stands' then
      v_label := v_row ->> 'name';
      if tg_op = 'INSERT' then
        perform private.log_activity('catalogue', 'stand_cree', 'Stand créé (à valider) : ' || coalesce(v_label, ''),
          v_owner, v_owner_name, jsonb_build_object('stand_id', v_row ->> 'id', 'name', v_label), v_owner);
      elsif tg_op = 'UPDATE' and (v_row ->> 'status') is distinct from (v_old ->> 'status') then
        perform private.log_activity('moderation',
          case when v_row ->> 'status' = 'approved' then 'stand_valide' else 'stand_refuse' end,
          case when v_row ->> 'status' = 'approved' then 'Stand validé : ' else 'Stand refusé : ' end || coalesce(v_label, ''),
          v_owner, v_owner_name, jsonb_build_object('stand_id', v_row ->> 'id', 'name', v_label, 'status', v_row ->> 'status'));
      elsif tg_op = 'DELETE' then
        perform private.log_activity('catalogue', 'stand_supprime', 'Stand supprimé : ' || coalesce(v_label, ''),
          v_owner, v_owner_name, jsonb_build_object('stand_id', v_row ->> 'id', 'name', v_label));
      end if;

    elsif tg_table_name = 'platform_reviews' then
      v_label := left(v_row ->> 'comment', 80);
      if tg_op = 'INSERT' then
        perform private.log_activity('moderation', 'avis_recu', 'Avis reçu (' || coalesce(v_row ->> 'rating', '?') || '/5) : ' || coalesce(v_owner_name, ''),
          v_owner, v_owner_name, jsonb_build_object('review_id', v_row ->> 'id', 'rating', v_row -> 'rating', 'extrait', v_label), v_owner);
      elsif tg_op = 'UPDATE' and (v_row ->> 'status') is distinct from (v_old ->> 'status')
            and (v_row ->> 'status') in ('approved', 'rejected') then
        perform private.log_activity('moderation',
          case when v_row ->> 'status' = 'approved' then 'avis_valide' else 'avis_refuse' end,
          case when v_row ->> 'status' = 'approved' then 'Avis validé : ' else 'Avis refusé : ' end || coalesce(v_owner_name, ''),
          v_owner, v_owner_name, jsonb_build_object('review_id', v_row ->> 'id', 'extrait', v_label));
      elsif tg_op = 'DELETE' then
        perform private.log_activity('moderation', 'avis_supprime', 'Avis supprimé : ' || coalesce(v_owner_name, ''),
          v_owner, v_owner_name, jsonb_build_object('review_id', v_row ->> 'id', 'extrait', v_label));
      end if;
    end if;
  exception when others then
    raise warning 'activity_log catalog: %', sqlerrm;
  end;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_log_products on public.products;
create trigger trg_log_products
  after insert or delete on public.products
  for each row execute function private.trg_log_catalog();

drop trigger if exists trg_log_stands on public.stands;
create trigger trg_log_stands
  after insert or update of status or delete on public.stands
  for each row execute function private.trg_log_catalog();

drop trigger if exists trg_log_reviews on public.platform_reviews;
create trigger trg_log_reviews
  after insert or update of status or delete on public.platform_reviews
  for each row execute function private.trg_log_catalog();

-- 3.7 Administrateurs nommés (table déjà tenue par owner_set_admin) et gestionnaires des clubs
create or replace function private.trg_log_admin_audit()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  begin
    perform private.log_activity('admin',
      case when new.action = 'granted' then 'admin_nomme' else 'admin_retire' end,
      case when new.action = 'granted' then 'Administrateur nommé : ' else 'Administrateur retiré : ' end
        || coalesce(new.target_name, new.target_email, ''),
      new.target_user_id, coalesce(new.target_name, new.target_email),
      jsonb_build_object('email', new.target_email), new.actor_id);
  exception when others then
    raise warning 'activity_log admin_audit: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_log_admin_audit on private.admin_audit;
create trigger trg_log_admin_audit
  after insert on private.admin_audit
  for each row execute function private.trg_log_admin_audit();

create or replace function private.trg_log_club_managers()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  v_name text;
begin
  begin
    if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
      return old;
    end if;
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into v_name from public.profiles p where p.id = v_user;
    perform private.log_activity('admin',
      case when tg_op = 'INSERT' then 'gestionnaire_clubs_ajoute' else 'gestionnaire_clubs_retire' end,
      case when tg_op = 'INSERT' then 'Gestionnaire des clubs ajouté : ' else 'Gestionnaire des clubs retiré : ' end || coalesce(v_name, ''),
      v_user, v_name, '{}'::jsonb);
  exception when others then
    raise warning 'activity_log club_managers: %', sqlerrm;
  end;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_log_club_managers on private.club_managers;
create trigger trg_log_club_managers
  after insert or delete on private.club_managers
  for each row execute function private.trg_log_club_managers();

revoke all on function private.trg_log_profiles() from public, anon, authenticated;
revoke all on function private.trg_log_payments() from public, anon, authenticated;
revoke all on function private.trg_log_grants() from public, anon, authenticated;
revoke all on function private.trg_log_free_standard() from public, anon, authenticated;
revoke all on function private.trg_log_trials() from public, anon, authenticated;
revoke all on function private.trg_log_catalog() from public, anon, authenticated;
revoke all on function private.trg_log_admin_audit() from public, anon, authenticated;
revoke all on function private.trg_log_club_managers() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Reprise de l'existant (une seule fois : seulement si le journal est vide)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.activity_log) then
    return;
  end if;

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select p.created_at, 'compte', 'inscription',
         'Nouvelle inscription : ' || coalesce(nullif(btrim(p.full_name), ''), p.email, 'compte sans nom'),
         p.id, coalesce(nullif(btrim(p.full_name), ''), p.email), p.id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('email', p.email, 'backfill', true)
    from public.profiles p;

  insert into public.activity_log (created_at, category, action, summary, actor_name, target_id, target_name, details)
  select sp.created_at, 'paiement', 'paiement_reussi',
         'Paiement réussi : ' || coalesce(nullif(btrim(p.full_name), ''), p.email, '') || ' · ' || sp.tier::text || ' · ' || sp.amount || ' FCFA',
         'Système', sp.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('tier', sp.tier::text, 'amount', sp.amount, 'payment_id', sp.id, 'backfill', true)
    from public.subscription_payments sp
    left join public.profiles p on p.id = sp.user_id
   where sp.status::text = 'paid';

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select g.created_at, 'admin', 'abonnement_offert',
         'Abonnement offert : ' || coalesce(nullif(btrim(p.full_name), ''), p.email, '') || ' · ' || g.tier::text || ' · ' || g.days || ' jours',
         g.admin_id, nullif(btrim(a.full_name), ''), g.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('tier', g.tier::text, 'days', g.days, 'note', g.note, 'backfill', true)
    from private.subscription_grants g
    left join public.profiles p on p.id = g.user_id
    left join public.profiles a on a.id = g.admin_id;

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select c.claimed_at, 'abonnement', 'standard_gratuit',
         'STANDARD gratuit activé : ' || coalesce(nullif(btrim(p.full_name), ''), p.email, ''),
         c.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), c.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('expires_at', c.expires_at, 'backfill', true)
    from private.free_standard_claims c
    left join public.profiles p on p.id = c.user_id;

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select pr.created_at, 'catalogue', 'produit_publie',
         'Produit publié : ' || pr.name || ' (' || coalesce(nullif(btrim(p.full_name), ''), p.email, '') || ')',
         pr.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), pr.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('product_id', pr.id, 'name', pr.name, 'backfill', true)
    from public.products pr
    left join public.profiles p on p.id = pr.user_id;

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select s.created_at, 'catalogue', 'stand_cree',
         'Stand créé : ' || s.name,
         s.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), s.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('stand_id', s.id, 'name', s.name, 'status', s.status::text, 'backfill', true)
    from public.stands s
    left join public.profiles p on p.id = s.user_id;

  insert into public.activity_log (created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details)
  select r.created_at, 'moderation', 'avis_recu',
         'Avis reçu (' || r.rating || '/5) : ' || coalesce(nullif(btrim(p.full_name), ''), p.email, ''),
         r.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), r.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email),
         jsonb_build_object('review_id', r.id, 'rating', r.rating, 'extrait', left(r.comment, 80), 'backfill', true)
    from public.platform_reviews r
    left join public.profiles p on p.id = r.user_id;
end
$$;

-- ---------------------------------------------------------------------
-- 5. Temps réel (seuls les administrateurs reçoivent les événements : RLS)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_log'
  ) then
    alter publication supabase_realtime add table public.activity_log;
  end if;
end
$$;

commit;

-- Vérifications (lecture seule) :
-- select count(*), min(created_at), max(created_at) from public.activity_log;
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime';
-- select tgname from pg_trigger where tgname like 'trg_log_%';

-- ===== RETOUR EN ARRIÈRE (seulement en cas de problème) =====
-- begin;
-- alter publication supabase_realtime drop table public.activity_log;
-- drop trigger if exists trg_log_profiles on public.profiles;
-- drop trigger if exists trg_log_payments on public.subscription_payments;
-- drop trigger if exists trg_log_grants on private.subscription_grants;
-- drop trigger if exists trg_log_free_standard on private.free_standard_claims;
-- drop trigger if exists trg_log_trials on private.trial_history;
-- drop trigger if exists trg_log_products on public.products;
-- drop trigger if exists trg_log_stands on public.stands;
-- drop trigger if exists trg_log_reviews on public.platform_reviews;
-- drop trigger if exists trg_log_admin_audit on private.admin_audit;
-- drop trigger if exists trg_log_club_managers on private.club_managers;
-- drop function if exists private.trg_log_profiles(), private.trg_log_payments(), private.trg_log_grants(),
--   private.trg_log_free_standard(), private.trg_log_trials(), private.trg_log_catalog(),
--   private.trg_log_admin_audit(), private.trg_log_club_managers();
-- drop function if exists private.log_activity(text, text, text, uuid, text, jsonb, uuid);
-- drop table if exists public.activity_log;   -- efface l'historique : à ne faire qu'en dernier recours
-- commit;
