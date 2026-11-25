import type { Profile } from "./types";

/**
 * Numéro WhatsApp obligatoire pour tout compte connecté (comptes Google compris).
 * Ces pages recueillent déjà le numéro, ou doivent rester lisibles sans lui :
 * la fenêtre « Ajoutez votre numéro » n'y apparaît pas.
 */
export const PHONE_GATE_EXEMPT_PATHS = [
  "/verification-carte",
  "/compte-personnel",
  "/devenir-vendeur",
  "/conditions-generales",
  "/politique-confidentialite",
  "/politique-securite",
  "/mentions-legales",
  "/login",
  "/register",
  "/auth",
];

export function isPhoneGateExempt(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PHONE_GATE_EXEMPT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** Vrai pour un compte connecté sans numéro (le propriétaire du site, rôle ADMIN, n'est pas concerné). */
export function needsPhone(profile: Pick<Profile, "role" | "phone"> | null | undefined): boolean {
  return Boolean(profile && profile.role !== "ADMIN" && !profile.phone?.trim());
}
