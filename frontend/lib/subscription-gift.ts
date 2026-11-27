import { createClient, isSupabaseConfigured } from "./supabase";
import type { SubscriptionTier } from "./types";

/** Abonnement offert par un administrateur, pas encore annoncé à l'utilisateur. */
export type SubscriptionGift = {
  id: string;
  tier: SubscriptionTier;
  startsAt: string;
  endsAt: string;
};

const TIERS: SubscriptionTier[] = ["STANDARD", "PREMIUM", "VIP"];

/**
 * Dernier abonnement offert non vu du compte connecté (RPC my_pending_subscription_gift), ou null.
 * Toute erreur (fonction pas encore créée en base, réseau…) donne null : pas de notification, rien ne casse.
 */
export async function getPendingSubscriptionGift(): Promise<SubscriptionGift | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = createClient();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("my_pending_subscription_gift");
  if (error) return null;
  const row = (Array.isArray(data) ? data[0] : data) as
    | { id?: unknown; tier?: unknown; starts_at?: unknown; ends_at?: unknown }
    | null
    | undefined;
  if (!row || typeof row.id !== "string" || typeof row.starts_at !== "string" || typeof row.ends_at !== "string") return null;
  if (!TIERS.includes(row.tier as SubscriptionTier)) return null;
  return { id: row.id, tier: row.tier as SubscriptionTier, startsAt: row.starts_at, endsAt: row.ends_at };
}

/** « En profiter » : la notification ne s'affichera plus (RPC ack_subscription_gift). */
export async function acknowledgeSubscriptionGift(giftId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const supabase = createClient();
  if (!supabase) return;
  const { error } = await supabase.rpc("ack_subscription_gift", { p_grant_id: giftId });
  if (error) console.error("SUPABASE ERROR (acknowledgeSubscriptionGift):", error);
}
