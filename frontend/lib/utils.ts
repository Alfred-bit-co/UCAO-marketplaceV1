import { CURRENCY } from "./constants";
import type { Profile, UserRole, VerificationStatus } from "./types";

export function formatPrice(value: number | string | null | undefined): string {
  return `${Number(value ?? 0).toLocaleString("fr-FR")} ${CURRENCY}`;
}

/**
 * Titre d'une page produit : « {nom} – {prix} FCFA ».
 * Le modèle du layout ajoute ensuite « | UCAO Marketplace » (ne pas le répéter ici).
 */
export function productPageTitle(name: string, price: number | string | null | undefined): string {
  return `${name.trim()} – ${formatPrice(price)}`;
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function getStandLimit(role: string): number {
  if (role === "VIP") return 5;
  if (role === "PREMIUM") return 1;
  return 0;
}

export function getProductLimit(tier: string): number {
  if (tier === "VIP") return 30;
  if (tier === "PREMIUM") return 10;
  if (tier === "STANDARD") return 5;
  return 0;
}

export function isValidPhoneNumber(value: string): boolean {
  return /^\+\d{8,15}$/.test(value);
}

/**
 * Normalise un numéro WhatsApp saisi par un vendeur.
 * - Togo : « 92 98 29 26 », « 92982926 », « 228 92982926 », « 00228… » ou « +228… » → « +22892982926 »
 *   (toujours exactement 8 chiffres après +228).
 * - Autre pays : numéro international complet, « + » ou « 00 » puis 8 à 15 chiffres (ex. +22997000000).
 * Renvoie null si le numéro n'est pas exploitable.
 */
export function normalizeWhatsAppNumber(input: string): string | null {
  let value = input.trim().replace(/[\s.\-()/]/g, "");
  if (value.startsWith("00")) value = "+" + value.slice(2);

  if (/^\d{8}$/.test(value)) return `+228${value}`;
  if (/^228\d{8}$/.test(value)) return `+${value}`;
  if (value.startsWith("+228")) return /^\+228\d{8}$/.test(value) ? value : null;
  return /^\+\d{8,15}$/.test(value) ? value : null;
}

/** Échappe les caractères spéciaux des requêtes ilike Supabase/Postgres. */
export function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, (char) => `\\${char}`);
}

/**
 * Valide le paramètre « next » d'une URL : seules les adresses internes au site
 * sont acceptées (pas de « //site.com » ni de « https://… »), sinon null.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("://")) return null;
  // Les navigateurs suppriment tabulations et retours à la ligne et lisent « \ » comme « / » :
  // « /\t/site.com » ou « /\site.com » deviendraient « //site.com ». On refuse ces caractères.
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

/** Type de compte choisi à l'inscription : étudiant (carte d'étudiant) ou personnel de l'UCAO (profession). */
export type AccountType = "etudiant" | "personnel";
export const STAFF_ACCOUNT_TYPE: AccountType = "personnel";

/**
 * Compte créé avec le choix « Personnel de l'UCAO » (ou l'ancienne page /inscription-admin).
 * Cette marque, écrite par le navigateur, ne sert qu'à choisir la page affichée après la
 * confirmation de l'e-mail : elle ne donne AUCUN droit (la profession est vérifiée par un admin,
 * et seul le propriétaire du site nomme un administrateur).
 */
export function isStaffSignup(metadata: unknown): boolean {
  const data = metadata as { account_type?: unknown; signup_kind?: unknown } | null | undefined;
  return data?.account_type === STAFF_ACCOUNT_TYPE || data?.signup_kind === "admin";
}

export function getPostLoginRedirect(profile: Pick<Profile, "role" | "verification_status">, next?: string | null): string {
  if (profile.role === "ADMIN") return "/admin";
  const safeNext = safeNextPath(next);
  if (safeNext) return safeNext;
  if (profile.role === "VENDEUR") return "/dashboard";
  return "/products";
}

const GOOGLE_ONBOARDING_PATH = "/verification-carte?oauth=google";
const GOOGLE_STAFF_ONBOARDING_PATH = "/verification-carte?oauth=google&profil=personnel";

/**
 * Destination après une connexion Google réussie (règles appliquées dans cet ordre) :
 * admin → /admin ; conditions non acceptées ou carte d'étudiant jamais envoyée → onboarding ;
 * vendeur → /dashboard ; sinon ?next= s'il est sûr, ou /products.
 * Profil illisible (null) → onboarding, comme l'ancien flux.
 * « Carte envoyée » = student_id_url renseigné (verification_status vaut « pending » par défaut,
 * même sans carte, et ne prouve donc pas l'envoi).
 * cardRequired = false (carte facultative, valeur lue par isStudentCardRequired) : l'onboarding est terminé
 * quand téléphone, filière et niveau sont renseignés. Ce n'est qu'une redirection d'affichage :
 * le middleware revérifie côté serveur avant « Devenir vendeur ».
 * Personnel de l'UCAO (account_type « personnel ») : pas de carte, l'onboarding est terminé dès que
 * la profession est déclarée ; sans ?next=, il arrive sur /compte-personnel (état de la vérification).
 * wantsStaff = la personne a choisi « Personnel de l'UCAO » avant de cliquer sur Google : l'onboarding
 * s'ouvre alors sur le formulaire « profession » au lieu de la carte d'étudiant.
 */
export function getGoogleLoginRedirect(
  profile: Pick<Profile, "role" | "cgu_accepted_at" | "student_id_url" | "phone" | "field_of_study" | "study_level" | "account_type" | "profession"> | null,
  next?: string | null,
  cardRequired = true,
  wantsStaff = false,
): string {
  const isStaff = profile?.account_type === STAFF_ACCOUNT_TYPE;
  const onboarding = wantsStaff || isStaff ? GOOGLE_STAFF_ONBOARDING_PATH : GOOGLE_ONBOARDING_PATH;
  if (!profile) return onboarding;
  if (profile.role === "ADMIN") return "/admin";
  if (!profile.cgu_accepted_at) return onboarding;
  if (isStaff) {
    if (!profile.profession?.trim()) return onboarding;
    if (profile.role === "VENDEUR") return "/dashboard";
    return safeNextPath(next) ?? "/compte-personnel";
  }
  if (cardRequired) {
    if (!profile.student_id_url) return onboarding;
  } else if (!profile.phone?.trim() || !profile.field_of_study?.trim() || !profile.study_level?.trim()) {
    return onboarding;
  }
  if (profile.role === "VENDEUR") return "/dashboard";
  return safeNextPath(next) ?? "/products";
}

export function isVerified(profile: Pick<Profile, "role" | "verification_status">): boolean {
  return profile.role === "ADMIN" || profile.verification_status === "approved";
}

export function verificationLabel(status?: VerificationStatus | null): string {
  switch (status) {
    case "approved":
      return "Validé";
    case "rejected":
      return "Refusé";
    default:
      return "En attente";
  }
}

export function roleLabel(role: UserRole): string {
  switch (role) {
    case "ADMIN":
      return "Administrateur";
    case "VENDEUR":
      return "Vendeur";
    default:
      return "Acheteur";
  }
}
