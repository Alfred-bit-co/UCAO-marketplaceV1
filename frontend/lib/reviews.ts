import { getPublicProfiles, type PublicProfile } from "./public-profiles";
import { SESSION_EXPIRED, friendlyError } from "./errors";
import { createClient, isSupabaseConfigured } from "./supabase";
import { withPageRefresh } from "./page-refresh";

export type PlatformReview = {
  id: string;
  rating: number;
  comment: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  author: { name: string; role: string } | null;
};

export type ReviewAdminResult = {
  reviews: PlatformReview[];
  error: string | null;
};

type ReviewRow = {
  id: string;
  user_id: string;
  rating: number;
  comment: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

type MyReviewRow = {
  id: string;
  rating: number;
  comment: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

function mapReviewRow(row: ReviewRow, profile?: PublicProfile): PlatformReview {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    status: row.status,
    created_at: row.created_at,
    author: profile ? { name: profile.full_name, role: profile.role } : null,
  };
}

export async function getApprovedReviews(limit = 6): Promise<PlatformReview[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("platform_reviews")
    .select("id, user_id, rating, comment, status, created_at")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) {
    console.error("SUPABASE ERROR (getApprovedReviews):", error);
    return [];
  }

  return mapReviewRows(data as unknown as ReviewRow[]);
}

export async function getMyReview(userId: string): Promise<PlatformReview | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = createClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("platform_reviews")
    .select("id, rating, comment, status, created_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("SUPABASE ERROR (getMyReview):", error);
    return null;
  }
  return data ? { ...(data as unknown as MyReviewRow), author: null } : null;
}

async function submitReviewWrite(
  userId: string,
  payload: { rating: number; comment: string },
): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured()) return { error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const supabase = createClient();
  if (!supabase) return { error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  // La base n'accepte l'avis que si la session en cours appartient à ce compte (auth.uid() = user_id).
  // On relit donc la session au moment de l'envoi : elle a pu expirer, ou changer dans un autre onglet.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: SESSION_EXPIRED };
  if (user.id !== userId) {
    return { error: "Vous avez changé de compte dans un autre onglet. Rechargez la page, puis renvoyez votre avis." };
  }

  const { error } = await supabase
    .from("platform_reviews")
    .upsert({ user_id: user.id, rating: payload.rating, comment: payload.comment }, { onConflict: "user_id" });

  if (error) {
    console.error("SUPABASE ERROR (submitReview):", error);
    return { error: friendlyError(error, "Impossible d'envoyer votre avis pour le moment. Réessayez dans quelques instants.") };
  }
  return { error: null };
}

export async function getPendingReviewsForAdmin(): Promise<PlatformReview[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("platform_reviews")
    .select("id, user_id, rating, comment, status, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error || !data) {
    console.error("SUPABASE ERROR (getPendingReviewsForAdmin):", error);
    return [];
  }

  return mapReviewRows(data as unknown as ReviewRow[]);
}

export async function getAllReviewsForAdmin(): Promise<ReviewAdminResult> {
  if (!isSupabaseConfigured()) return { reviews: [], error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const supabase = createClient();
  if (!supabase) return { reviews: [], error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  const { data, error } = await supabase
    .from("platform_reviews")
    .select("id, user_id, rating, comment, status, created_at")
    .order("created_at", { ascending: false });

  if (error || !data) {
    console.error("SUPABASE ERROR (getAllReviewsForAdmin):", error);
    return {
      reviews: [],
      error: friendlyError(error, "Impossible de charger les avis pour le moment. Rechargez la page."),
    };
  }

  return { reviews: await mapReviewRows(data as unknown as ReviewRow[]), error: null };
}

export async function getReviewStats(): Promise<{
  total: number;
  approved: number;
  pending: number;
  rejected: number;
}> {
  if (!isSupabaseConfigured()) return { total: 0, approved: 0, pending: 0, rejected: 0 };
  const supabase = createClient();
  if (!supabase) return { total: 0, approved: 0, pending: 0, rejected: 0 };

  const [{ count: total }, { count: approved }, { count: pending }, { count: rejected }] = await Promise.all([
    supabase.from("platform_reviews").select("id", { count: "exact", head: true }),
    supabase.from("platform_reviews").select("id", { count: "exact", head: true }).eq("status", "approved"),
    supabase.from("platform_reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("platform_reviews").select("id", { count: "exact", head: true }).eq("status", "rejected"),
  ]);

  return {
    total: total ?? 0,
    approved: approved ?? 0,
    pending: pending ?? 0,
    rejected: rejected ?? 0,
  };
}

async function deleteReviewWrite(reviewId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const supabase = createClient();
  if (!supabase) return false;

  const { error } = await supabase
    .from("platform_reviews")
    .delete()
    .eq("id", reviewId)
    .eq("user_id", userId);
  if (error) console.error("SUPABASE ERROR (deleteReview):", error);
  return !error;
}

async function deleteReviewForAdminWrite(reviewId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const supabase = createClient();
  if (!supabase) return false;

  const { error } = await supabase.from("platform_reviews").delete().eq("id", reviewId);
  if (error) console.error("SUPABASE ERROR (deleteReviewForAdmin):", error);
  return !error;
}

async function updateReviewStatusWrite(
  reviewId: string,
  status: "approved" | "rejected",
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const supabase = createClient();
  if (!supabase) return false;

  const { error } = await supabase.from("platform_reviews").update({ status }).eq("id", reviewId);
  if (error) console.error("SUPABASE ERROR (updateReviewStatus):", error);
  return !error;
}

export async function getPlatformStats(): Promise<{ products: number; vendors: number }> {
  if (!isSupabaseConfigured()) return { products: 0, vendors: 0 };
  const supabase = createClient();
  if (!supabase) return { products: 0, vendors: 0 };

  const [{ count: products }, { count: vendors }] = await Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }),
    supabase.from("public_profiles").select("id", { count: "exact", head: true }).eq("role", "VENDEUR"),
  ]);

  return { products: products ?? 0, vendors: vendors ?? 0 };
}

async function mapReviewRows(rows: ReviewRow[]): Promise<PlatformReview[]> {
  const profiles = await getPublicProfiles(rows.map((row) => row.user_id));
  return rows.map((row) => mapReviewRow(row, profiles.get(row.user_id)));
}

// Après chaque écriture, le cache des pages est vidé (voir lib/page-refresh.ts).
export const submitReview = withPageRefresh(submitReviewWrite);
export const deleteReview = withPageRefresh(deleteReviewWrite);
export const deleteReviewForAdmin = withPageRefresh(deleteReviewForAdminWrite);
export const updateReviewStatus = withPageRefresh(updateReviewStatusWrite);
