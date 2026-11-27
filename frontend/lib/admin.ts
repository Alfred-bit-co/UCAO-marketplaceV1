import { friendlyError } from "./errors";
import { createClient, isSupabaseConfigured } from "./supabase";
import { escapeIlike } from "./utils";
import type { Profile, SubscriptionTier, UserRole } from "./types";
import type { AdminUserOverview } from "./admin-users";
import { withPageRefresh } from "./page-refresh";
export type MonthlySignup = { month: string; count: number };
export type RoleCount = { role: UserRole; count: number };
export type TierCount = { tier: SubscriptionTier; count: number };
export type AdminStats = {
  totalUsers: number;
  totalVendors: number;
  totalProducts: number;
  pendingStands: number;
  pendingVerifications: number;
  totalReviews: number;
  approvedReviews: number;
};
export async function getAdminStats(): Promise<AdminStats> {
  const empty: AdminStats = {
    totalUsers: 0,
    totalVendors: 0,
    totalProducts: 0,
    pendingStands: 0,
    pendingVerifications: 0,
    totalReviews: 0,
    approvedReviews: 0,
  };
  if (!isSupabaseConfigured()) return empty;
  const supabase = createClient();
  if (!supabase) return empty;
  const [users, vendors, products, stands, verifications, reviews, approvedReviews] = await Promise.all([
    supabase.from("profiles").select("*", { count: "exact", head: true }),
    supabase.from("profiles").select("*", { count: "exact", head: true }).eq("role", "VENDEUR"),
    supabase.from("products").select("*", { count: "exact", head: true }),
    supabase.from("stands").select("*", { count: "exact", head: true }).eq("status", "pending"),
    supabase
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("verification_status", "pending")
      .not("student_id_url", "is", null),
    supabase.from("platform_reviews").select("*", { count: "exact", head: true }),
    supabase.from("platform_reviews").select("*", { count: "exact", head: true }).eq("status", "approved"),
  ]);
  return {
    totalUsers: users.count ?? 0,
    totalVendors: vendors.count ?? 0,
    totalProducts: products.count ?? 0,
    pendingStands: stands.count ?? 0,
    pendingVerifications: verifications.count ?? 0,
    totalReviews: reviews.count ?? 0,
    approvedReviews: approvedReviews.count ?? 0,
  };
}
export async function getUsersByRole(): Promise<RoleCount[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("profiles").select("role");
  if (error || !data) return [];
  const counts = data.reduce<Record<UserRole, number>>(
    (acc, row) => {
      const role = row.role as UserRole;
      acc[role] = (acc[role] ?? 0) + 1;
      return acc;
    },
    { ACHETEUR: 0, VENDEUR: 0, ADMIN: 0 },
  );
  return (Object.entries(counts) as [UserRole, number][]).map(([role, count]) => ({ role, count }));
}
export async function getSubscriptionTierDistribution(): Promise<TierCount[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select("subscription_tier")
    .eq("role", "VENDEUR")
    .not("subscription_tier", "is", null);
  if (error || !data) return [];
  const counts = data.reduce<Record<SubscriptionTier, number>>(
    (acc, row) => {
      const tier = row.subscription_tier as SubscriptionTier;
      acc[tier] = (acc[tier] ?? 0) + 1;
      return acc;
    },
    { STANDARD: 0, PREMIUM: 0, VIP: 0 },
  );
  return (Object.entries(counts) as [SubscriptionTier, number][]).map(([tier, count]) => ({ tier, count }));
}
export async function getMonthlyUserSignups(): Promise<MonthlySignup[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select("created_at")
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  const buckets = data.reduce<Record<string, number>>((acc, row) => {
    if (!row.created_at) return acc;
    const month = row.created_at.slice(0, 7);
    acc[month] = (acc[month] ?? 0) + 1;
    return acc;
  }, {});
  return Object.entries(buckets).map(([month, count]) => ({ month, count }));
}
export async function getVendorSignupsByMonth(): Promise<MonthlySignup[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("vendor_signups_monthly").select("*");
  if (error || !data) {
    console.error("SUPABASE ERROR (getVendorSignupsByMonth):", error);
    return [];
  }
  return data
    .map((row: { month: string; new_vendors: number }) => ({ month: row.month, count: Number(row.new_vendors) }))
    .sort((a, b) => a.month.localeCompare(b.month));
}
export async function getProductPublishByMonth(): Promise<MonthlySignup[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("products").select("created_at").order("created_at", { ascending: true });
  if (error || !data) return [];
  const buckets = data.reduce<Record<string, number>>((acc, row) => { if (row.created_at) { const month = row.created_at.slice(0, 7); acc[month] = (acc[month] ?? 0) + 1; } return acc; }, {});
  return Object.entries(buckets).map(([month, count]) => ({ month, count }));
}
export async function searchProfiles(query: string): Promise<Profile[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  let request = supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(50);
  if (query.trim()) {
    const term = escapeIlike(query.trim());
    request = request.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);
  }
  const { data, error } = await request;
  if (error || !data) {
    console.error("SUPABASE ERROR (searchProfiles):", error);
    return [];
  }
  return data as Profile[];
}
/**
 * Suppression d'un compte par un administrateur.
 * Passe par la fonction Edge Supabase "admin-delete-user" (supabase/functions/admin-delete-user) :
 * elle vérifie que l'appelant est admin, supprime le compte (les produits, stands, avis et
 * paiements partent en cascade) et supprime aussi ses fichiers du stockage.
 */
async function deleteUserAccountWrite(userId: string): Promise<{ ok: boolean; message?: string }> {
  const supabase = createClient();
  if (!supabase) return { ok: false, message: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, message: "Vous devez être connecté." };
  try {
    // supabase.functions.invoke envoie automatiquement le jeton de la session en cours.
    const { data, error } = await supabase.functions.invoke("admin-delete-user", { body: { userId } });
    if (error) {
      let message = "Impossible de supprimer ce compte.";
      // Pour une réponse d'erreur du serveur, le détail est dans error.context (objet Response).
      const context = (error as { context?: Response }).context;
      if (context && typeof context.json === "function") {
        const body = await context.json().catch(() => null);
        if (body?.error) message = String(body.error);
      }
      console.error("ADMIN ERROR (deleteUserAccount):", error);
      return { ok: false, message };
    }
    if (data?.error) return { ok: false, message: String(data.error) };
    if (Array.isArray(data?.warnings) && data.warnings.length > 0) {
      console.warn("ADMIN WARNING (deleteUserAccount, nettoyage du stockage):", data.warnings);
    }
    return { ok: true };
  } catch (err) {
    console.error("ADMIN ERROR (deleteUserAccount):", err);
    return { ok: false, message: "Impossible de joindre le serveur. Vérifiez votre connexion internet, puis réessayez." };
  }
}
async function setUserSuspensionWrite(userId: string, suspended: boolean): Promise<{ ok: boolean; message?: string }> {
  const supabase = createClient();
  if (!supabase) return { ok: false, message: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  // Fonction SQL sécurisée (SECURITY DEFINER) : seul un ADMIN peut l'appeler avec succès.
  const { error } = await supabase.rpc("admin_set_suspension", { target_id: userId, suspended });
  if (error) {
    console.error("ADMIN ERROR (setUserSuspension):", error);
    return { ok: false, message: friendlyError(error, "Impossible de modifier la suspension du compte pour le moment. Réessayez dans quelques instants.") };
  }
  return { ok: true };
}
// ===== Tableau « Utilisateurs » et abonnements offerts (RPC réservées aux administrateurs) =====

export type { AdminUserOverview } from "./admin-users";

/** Tous les comptes avec leur abonnement, leurs paiements et leur inscription (RPC admin_users_overview). */
export async function getAdminUsersOverview(): Promise<AdminUserOverview[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_users_overview");
  if (error) {
    console.error("ADMIN ERROR (getAdminUsersOverview):", error);
    throw new Error("admin_users_overview");
  }
  return (data as AdminUserOverview[] | null) ?? [];
}

/** Erreurs levées par admin_grant_subscription -> texte lisible. */
const GRANT_ERRORS: Record<string, string> = {
  "Reserve aux administrateurs": "Action réservée aux administrateurs.",
  "Palier invalide": "Choisissez un palier : STANDARD, PREMIUM ou VIP.",
  "Duree invalide (1 a 90 jours)": "La durée doit être comprise entre 1 et 90 jours.",
  "Note trop longue": "La note ne doit pas dépasser 200 caractères.",
  "Profil introuvable": "Ce compte n'existe plus. Rechargez la page.",
  "Compte suspendu": "Ce compte est suspendu : réactivez-le avant de lui offrir un abonnement.",
};

/**
 * Offre (ou prolonge) un abonnement par la RPC admin_grant_subscription. Aucune écriture directe
 * dans profiles : la base vérifie l'administrateur, le palier, la durée et le compte.
 */
async function grantSubscriptionWrite(
  userId: string,
  tier: SubscriptionTier,
  days: number,
  note?: string,
): Promise<{ expiresAt: string | null; error: string | null }> {
  if (!isSupabaseConfigured()) return { expiresAt: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const supabase = createClient();
  if (!supabase) return { expiresAt: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const { data, error } = await supabase.rpc("admin_grant_subscription", {
    p_user_id: userId,
    p_tier: tier,
    p_days: days,
    p_note: note?.trim() ? note.trim() : null,
  });
  if (error) {
    console.error("ADMIN ERROR (grantSubscription):", error);
    const known = Object.entries(GRANT_ERRORS).find(([raw]) => (error.message ?? "").includes(raw));
    return { expiresAt: null, error: known ? known[1] : friendlyError(error, "Impossible d'offrir cet abonnement pour le moment. Réessayez dans quelques instants.") };
  }
  return { expiresAt: typeof data === "string" ? data : null, error: null };
}

// Après chaque écriture, le cache des pages est vidé (voir lib/page-refresh.ts).
export const deleteUserAccount = withPageRefresh(deleteUserAccountWrite);
export const setUserSuspension = withPageRefresh(setUserSuspensionWrite);
export const grantSubscription = withPageRefresh(grantSubscriptionWrite);
