-- =====================================================================
-- 2026-11-24 — STANDARD gratuit (freemium). DÉJÀ APPLIQUÉ dans Supabase
-- (migration « standard_gratuit_freemium »). NE PAS RÉEXÉCUTER : trace seulement.
--
-- Règles :
--  - STANDARD : gratuit, 5 produits, 1 photo par produit, 0 stand, 30 jours renouvelables en 1 clic
--    (RPC claim_free_standard). PREMIUM / VIP : payants, 5 photos par produit.
--  - Visibilité publique : seuls les N produits/stands les plus récents dans la limite du palier,
--    et seules les N premières photos (1 en STANDARD). Rien n'est supprimé, le propriétaire voit tout.
--  - Paiement : même palier = prolongation ; palier différent = nouvelle période dès maintenant.
--  - Admin : origine « gratuit » dans admin_users_overview.
-- =====================================================================

-- 1. Photos par palier
create or replace function public.tier_image_limit(tier public.subscription_tier)
returns integer language sql immutable set search_path to 'public' as $$
  select case tier when 'STANDARD' then 1 when 'PREMIUM' then 5 when 'VIP' then 5 end;
$$;

create or replace function private.limit_product_images()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_tier public.subscription_tier;
  v_limit integer;
begin
  select pr.subscription_tier into v_tier
    from public.products p join public.profiles pr on pr.id = p.user_id
   where p.id = new.product_id;
  v_limit := coalesce(public.tier_image_limit(v_tier), 1);
  if (select count(*) from public.product_images i where i.product_id = new.product_id) >= v_limit then
    if v_limit = 1 then
      raise exception 'Une seule photo par produit avec le palier STANDARD. Passez en PREMIUM pour en ajouter jusqu''a 5.';
    end if;
    raise exception 'Cinq photos au plus par produit';
  end if;
  return new;
end;
$function$;
revoke execute on function private.limit_product_images() from public, anon, authenticated;

-- 2. Visibilité publique dans la limite du palier
create or replace function private.is_product_public(p_user_id uuid, p_product_id uuid, p_created_at timestamptz)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((
    select private.is_active_vendor(p_user_id)
       and (select count(*) from public.products x
             where x.user_id = p_user_id
               and (x.created_at > p_created_at or (x.created_at = p_created_at and x.id > p_product_id)))
           < coalesce(public.tier_product_limit(pr.subscription_tier), 0)
      from public.profiles pr where pr.id = p_user_id
  ), false);
$$;

create or replace function private.is_image_public(p_product_id uuid, p_image_id uuid, p_position integer)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((
    select private.is_product_public(p.user_id, p.id, p.created_at)
       and (select count(*) from public.product_images i
             where i.product_id = p_product_id
               and (coalesce(i.position, 0) < coalesce(p_position, 0)
                    or (coalesce(i.position, 0) = coalesce(p_position, 0) and i.id < p_image_id)))
           < coalesce(public.tier_image_limit(pr.subscription_tier), 1)
      from public.products p join public.profiles pr on pr.id = p.user_id
     where p.id = p_product_id
  ), false);
$$;

create or replace function private.is_stand_public(p_user_id uuid, p_stand_id uuid, p_created_at timestamptz)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((
    select private.is_active_vendor(p_user_id)
       and (select count(*) from public.stands s
             where s.user_id = p_user_id
               and (s.created_at > p_created_at or (s.created_at = p_created_at and s.id > p_stand_id)))
           < coalesce(public.tier_stand_limit(pr.subscription_tier), 0)
      from public.profiles pr where pr.id = p_user_id
  ), false);
$$;

revoke execute on function private.is_product_public(uuid, uuid, timestamptz) from public;
revoke execute on function private.is_image_public(uuid, uuid, integer) from public;
revoke execute on function private.is_stand_public(uuid, uuid, timestamptz) from public;
grant execute on function private.is_product_public(uuid, uuid, timestamptz) to anon, authenticated;
grant execute on function private.is_image_public(uuid, uuid, integer) to anon, authenticated;
grant execute on function private.is_stand_public(uuid, uuid, timestamptz) to anon, authenticated;

drop policy if exists "Products readable by owner, admin or active vendor" on public.products;
create policy "Products readable by owner, admin or within tier limit" on public.products
  for select using (
    (select auth.uid()) = user_id
    or (select private.is_admin())
    or private.is_product_public(user_id, id, created_at)
  );

drop policy if exists "Product images are readable" on public.product_images;
create policy "Product images readable by owner, admin or within tier limit" on public.product_images
  for select using (
    exists (select 1 from public.products p where p.id = product_images.product_id and p.user_id = (select auth.uid()))
    or (select private.is_admin())
    or private.is_image_public(product_id, id, position)
  );

drop policy if exists "Stands readable by owner, admin or approved active vendor" on public.stands;
create policy "Stands readable by owner, admin or approved within tier limit" on public.stands
  for select using (
    (select auth.uid()) = user_id
    or (select private.is_admin())
    or (status = 'approved'::public.stand_status and private.is_stand_public(user_id, id, created_at))
  );

create index if not exists idx_products_user_created on public.products (user_id, created_at desc);
create index if not exists idx_stands_user_created on public.stands (user_id, created_at desc);
create index if not exists idx_product_images_product_position on public.product_images (product_id, position);

-- 3. STANDARD gratuit en un clic (30 jours)
create table if not exists private.free_standard_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  claimed_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists free_standard_claims_user_idx on private.free_standard_claims (user_id, claimed_at desc);

create or replace function public.claim_free_standard()
returns timestamptz language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_new timestamptz;
  v_was_active_standard boolean;
begin
  if v_uid is null then raise exception 'Non authentifie'; end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then raise exception 'Profil introuvable'; end if;
  if v_profile.role = 'ADMIN' then raise exception 'Un administrateur ne peut pas activer de palier'; end if;
  if v_profile.is_active is not true then raise exception 'Compte suspendu'; end if;
  if nullif(trim(coalesce(v_profile.phone, '')), '') is null then raise exception 'Telephone requis'; end if;
  if v_profile.student_id_url is null
     and not (v_profile.account_type = 'personnel' and v_profile.verification_status = 'approved')
     and not coalesce((select private.is_admin()), false)
     and (v_profile.account_type = 'personnel' or public.student_card_required())
  then raise exception 'Verification requise'; end if;
  if v_profile.subscription_expires_at is not null and v_profile.subscription_expires_at > now()
     and v_profile.subscription_tier in ('PREMIUM', 'VIP') then
    raise exception 'Abonnement payant deja actif';
  end if;

  v_was_active_standard := v_profile.subscription_tier = 'STANDARD'
    and v_profile.subscription_expires_at is not null and v_profile.subscription_expires_at > now();
  v_new := greatest(coalesce(v_profile.subscription_expires_at, now()), now() + interval '30 days');

  update public.profiles
     set role = 'VENDEUR', subscription_tier = 'STANDARD',
         subscription_activated_at = case when v_was_active_standard then subscription_activated_at else now() end,
         subscription_expires_at = v_new,
         cgu_accepted_at = coalesce(cgu_accepted_at, now())
   where id = v_uid;

  insert into private.free_standard_claims (user_id, expires_at) values (v_uid, v_new);
  return v_new;
end;
$$;
revoke all on function public.claim_free_standard() from public, anon;
grant execute on function public.claim_free_standard() to authenticated;

-- 4. Même palier = prolongation ; palier différent = nouvelle période dès maintenant
create or replace function public.activate_or_renew_subscription(p_user_id uuid, p_tier text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  v_tier public.subscription_tier;
  v_expires timestamptz;
  next_period_start timestamptz;
begin
  if p_tier not in ('STANDARD', 'PREMIUM', 'VIP') then raise exception 'Palier invalide'; end if;
  select subscription_tier, subscription_expires_at into v_tier, v_expires
    from public.profiles where id = p_user_id for update;
  if not found then raise exception 'Profil introuvable'; end if;
  if v_expires is not null and v_expires > now() and v_tier = p_tier::public.subscription_tier then
    next_period_start := v_expires;
  else
    next_period_start := now();
  end if;
  update public.profiles
     set role = case when role = 'ADMIN' then role else 'VENDEUR' end,
         subscription_tier = p_tier::public.subscription_tier,
         subscription_activated_at = case when next_period_start = now() then now() else subscription_activated_at end,
         subscription_expires_at = next_period_start + interval '1 month'
   where id = p_user_id;
end;
$function$;
revoke execute on function public.activate_or_renew_subscription(uuid, text) from public, anon, authenticated;

-- 5. admin_users_overview : nouvelle origine « gratuit » (dernier événement parmi paiement / offre / gratuit).
--    Définition complète appliquée en base, identique à 20261122 + jointure private.free_standard_claims.
