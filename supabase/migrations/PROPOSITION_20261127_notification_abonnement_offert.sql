-- =====================================================================================
-- PROPOSITION (à exécuter dans l'éditeur SQL de Supabase) — 27/11/2026
-- Notification « Félicitations, vous avez reçu un abonnement » à la connexion.
--
-- Quand un administrateur offre un abonnement (public.admin_grant_subscription), une ligne
-- est ajoutée dans private.subscription_grants. Cette table n'est pas lisible par le site :
-- on ajoute deux fonctions limitées au compte connecté.
--
--   1. Colonne seen_at : date à laquelle l'utilisateur a vu la notification (null = pas encore).
--   2. public.my_pending_subscription_gift() : le dernier abonnement offert non vu et encore valide
--      (palier, date de début, date de fin). Uniquement les lignes de auth.uid().
--   3. public.ack_subscription_gift(p_grant_id) : « En profiter » -> marque cet abonnement offert
--      (et les plus anciens) comme vus. Uniquement les lignes de auth.uid().
--
-- Les abonnements déjà offerts et encore valides seront annoncés à la prochaine connexion.
-- Sans ce script, le site fonctionne : la notification ne s'affiche simplement pas.
-- =====================================================================================

alter table private.subscription_grants
  add column if not exists seen_at timestamptz;

create index if not exists subscription_grants_user_unseen_idx
  on private.subscription_grants (user_id, created_at desc)
  where seen_at is null;

-- Date de début : si l'administrateur a prolongé le même palier encore actif, la période offerte
-- commence à l'ancienne date de fin (même calcul que dans admin_grant_subscription) ; sinon au jour du cadeau.
create or replace function public.my_pending_subscription_gift()
returns table (id uuid, tier text, starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id,
         g.tier::text,
         case
           when g.previous_tier = g.tier and g.previous_expires_at > g.created_at then g.previous_expires_at
           else g.created_at
         end,
         g.new_expires_at
    from private.subscription_grants g
   where g.user_id = (select auth.uid())
     and g.seen_at is null
     and g.new_expires_at > now()
   order by g.created_at desc
   limit 1;
$$;

create or replace function public.ack_subscription_gift(p_grant_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.subscription_grants g
     set seen_at = now()
   where g.user_id = (select auth.uid())
     and g.seen_at is null
     and g.created_at <= (
       select s.created_at from private.subscription_grants s
        where s.id = p_grant_id and s.user_id = (select auth.uid())
     );
$$;

revoke all on function public.my_pending_subscription_gift() from public, anon;
revoke all on function public.ack_subscription_gift(uuid) from public, anon;
grant execute on function public.my_pending_subscription_gift() to authenticated;
grant execute on function public.ack_subscription_gift(uuid) to authenticated;

-- Retour arrière :
-- drop function if exists public.ack_subscription_gift(uuid);
-- drop function if exists public.my_pending_subscription_gift();
-- drop index if exists private.subscription_grants_user_unseen_idx;
-- alter table private.subscription_grants drop column if exists seen_at;
