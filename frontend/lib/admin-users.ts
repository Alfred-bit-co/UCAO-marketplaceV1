import type { SubscriptionTier } from "./types";
import { buildWhatsAppUrl } from "./whatsapp";

/**
 * Petites fonctions pures du tableau « Utilisateurs » du centre de pilotage.
 * Aucune n'écrit quoi que ce soit : elles trient, comptent et mettent en forme les lignes
 * renvoyées par la RPC admin_users_overview().
 */

/** Ligne renvoyée par la RPC public.admin_users_overview() (réservée aux administrateurs). */
export type AdminUserOverview = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: "ACHETEUR" | "VENDEUR" | "ADMIN" | string;
  subscription_tier: SubscriptionTier | null;
  subscription_expires_at: string | null;
  is_active: boolean | null;
  has_student_card: boolean | null;
  verification_status: string | null;
  account_type: string | null;
  signup_provider: "google" | "email" | string | null;
  created_at: string;
  subscription_source: "paye" | "offert" | "essai" | "manuel" | "gratuit" | null;
  last_paid_at: string | null;
  /** Total payé, en FCFA. */
  total_paid: number | null;
  /** Paiement resté « pending » plus d'1 h sans paiement réussi ensuite, sinon null. */
  abandoned_payment_at: string | null;
};

export type UserFilter = "tous" | "vendeurs" | "acheteurs" | "expirent" | "abandon" | "sans-carte" | "doublons";

export const USER_FILTERS: { key: UserFilter; label: string }[] = [
  { key: "tous", label: "Tous" },
  { key: "vendeurs", label: "Vendeurs actifs" },
  { key: "acheteurs", label: "Acheteurs" },
  { key: "expirent", label: "Expirent ≤ 7 j" },
  { key: "abandon", label: "Paiement abandonné" },
  { key: "sans-carte", label: "Sans carte" },
  { key: "doublons", label: "Doublons" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Jours restants avant une date (arrondi au jour supérieur : il reste 1 j tant qu'il reste quelques heures).
 * null si pas de date ou date illisible ; 0 ou moins si la date est passée.
 */
export function daysUntil(date: string | null | undefined, now: number = Date.now()): number | null {
  if (!date) return null;
  const time = new Date(date).getTime();
  if (Number.isNaN(time)) return null;
  return Math.ceil((time - now) / DAY_MS);
}

/** « dans 3 j », « Expiré » ou null (pas de date). */
export function expiryLabel(date: string | null | undefined, now: number = Date.now()): string | null {
  const days = daysUntil(date, now);
  if (days === null) return null;
  if (days <= 0) return "Expiré";
  return `dans ${days} j`;
}

export function isActiveVendor(user: Pick<AdminUserOverview, "role" | "subscription_expires_at">, now: number = Date.now()): boolean {
  const days = daysUntil(user.subscription_expires_at, now);
  return user.role === "VENDEUR" && days !== null && days > 0;
}

/** Vendeur dont l'abonnement est encore actif et expire dans les `withinDays` prochains jours. */
export function expiresWithin(
  user: Pick<AdminUserOverview, "role" | "subscription_expires_at">,
  withinDays = 7,
  now: number = Date.now(),
): boolean {
  if (!isActiveVendor(user, now)) return false;
  const time = new Date(user.subscription_expires_at as string).getTime();
  return time - now <= withinDays * DAY_MS;
}

/** Le personnel de l'UCAO n'a pas de carte d'étudiant : il n'est jamais compté « sans carte ». */
export function isMissingCard(user: Pick<AdminUserOverview, "has_student_card" | "account_type" | "role">): boolean {
  return !user.has_student_card && user.account_type !== "personnel" && user.role !== "ADMIN";
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Recherche dans le nom, l'e-mail et le téléphone (le téléphone sans espaces ni « + »). */
export function matchesSearch(user: Pick<AdminUserOverview, "full_name" | "email" | "phone">, search: string): boolean {
  const query = normalizeText(search.trim());
  if (!query) return true;
  if (normalizeText(user.full_name).includes(query) || normalizeText(user.email).includes(query)) return true;
  const digits = query.replace(/\D/g, "");
  return digits.length >= 3 && (user.phone ?? "").replace(/\D/g, "").includes(digits);
}

export function filterUsers(
  users: AdminUserOverview[],
  filter: UserFilter,
  search: string,
  duplicates: Record<string, unknown>,
  now: number = Date.now(),
): AdminUserOverview[] {
  return users.filter((user) => {
    if (!matchesSearch(user, search)) return false;
    switch (filter) {
      case "vendeurs":
        return isActiveVendor(user, now);
      case "acheteurs":
        return user.role === "ACHETEUR";
      case "expirent":
        return expiresWithin(user, 7, now);
      case "abandon":
        return Boolean(user.abandoned_payment_at);
      case "sans-carte":
        return isMissingCard(user);
      case "doublons":
        return Boolean(duplicates[user.id]);
      default:
        return true;
    }
  });
}

/** Somme des montants payés (FCFA). */
export function totalCollected(users: Pick<AdminUserOverview, "total_paid">[]): number {
  return users.reduce((sum, user) => sum + (Number.isFinite(user.total_paid) ? Number(user.total_paid) : 0), 0);
}

export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] || "";
}

/** Message WhatsApp d'Alfred : relance douce si le paiement n'est pas allé au bout. */
export function adminWhatsAppMessage(user: Pick<AdminUserOverview, "full_name" | "abandoned_payment_at">): string {
  const name = firstName(user.full_name);
  const greeting = `Salut${name ? ` ${name}` : ""} 👋 C'est Alfred, de UCAO Marketplace.`;
  if (user.abandoned_payment_at) {
    return `${greeting} J'ai vu que ton paiement n'est pas allé au bout, rien n'a été prélevé. Tu as rencontré un souci ?`;
  }
  return greeting;
}

/** Lien wa.me (numéro réduit à ses chiffres, texte encodé) ; null sans téléphone. */
export function adminWhatsAppUrl(user: Pick<AdminUserOverview, "phone" | "full_name" | "abandoned_payment_at">): string | null {
  return buildWhatsAppUrl(user.phone, adminWhatsAppMessage(user));
}

/**
 * Date d'expiration estimée après « Offrir un abonnement », avec la même règle que la RPC
 * admin_grant_subscription : même palier encore actif => prolongation ; sinon nouvelle période dès maintenant.
 * Affichage seulement : la date réelle est celle renvoyée par la base.
 */
export function estimateGrantExpiry(
  user: Pick<AdminUserOverview, "subscription_tier" | "subscription_expires_at">,
  tier: SubscriptionTier,
  days: number,
  now: number = Date.now(),
): Date {
  const current = user.subscription_expires_at ? new Date(user.subscription_expires_at).getTime() : NaN;
  const extendsCurrent = user.subscription_tier === tier && Number.isFinite(current) && current > now;
  return new Date((extendsCurrent ? current : now) + days * DAY_MS);
}

/** Durée saisie valide pour la RPC (1 à 90 jours, entier). */
export function isValidGrantDays(days: number): boolean {
  return Number.isInteger(days) && days >= 1 && days <= 90;
}

/**
 * « +22893949133 » -> « +228 93 94 91 33 » (indicatif à 3 chiffres + 8 chiffres, Togo, Bénin…).
 * Les autres formats sont seulement débarrassés des espaces en trop.
 */
export function formatPhone(phone: string | null | undefined): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  // Indicatifs 22x (Togo +228, Bénin +229, Burkina +226, Niger +227…) suivis de 8 chiffres.
  if (raw.startsWith("+") && digits.length === 11 && digits.startsWith("22")) {
    return `+${digits.slice(0, 3)} ${digits.slice(3).replace(/(\d{2})(?=\d)/g, "$1 ")}`;
  }
  return raw.replace(/\s+/g, " ");
}
