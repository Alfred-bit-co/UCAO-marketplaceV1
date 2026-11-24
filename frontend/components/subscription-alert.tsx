"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Clock3, Lock } from "@/lib/icons";
import { claimFreeStandard } from "@/lib/subscriptions";
import type { SubscriptionTier } from "@/lib/types";

/**
 * Bandeau d'alerte avant l'expiration de l'abonnement (ou de l'essai gratuit) d'un vendeur.
 *
 * Paliers décidés pour le projet :
 *   - de 7 jours à 3 jours avant l'expiration  -> "info"
 *   - de 3 jours à 30 minutes avant            -> "warning"
 *   - les 30 dernières minutes (compte à rebours en direct) -> "critical"
 *   - après l'expiration                        -> "expired"
 *
 * Chaque message rappelle les conséquences : produits et stand masqués au public.
 * Pendant un essai gratuit (isTrial), les messages invitent à choisir un abonnement
 * plutôt qu'à "renouveler".
 * Palier STANDARD (gratuit) : le bouton renouvelle gratuitement en un clic (RPC claim_free_standard).
 * PREMIUM/VIP : on rappelle qu'il reste possible de continuer gratuitement en STANDARD.
 * Le calcul se base sur Date.now() : la base de données reste la référence réelle
 * (la policy RLS masque les contenus à la seconde où l'abonnement expire).
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const INFO_MS = 7 * DAY;
const WARNING_MS = 3 * DAY;
const CRITICAL_MS = 30 * MINUTE;

type AlertLevel = "none" | "info" | "warning" | "critical" | "expired";

type SubscriptionAlertProps = {
  /** Date d'expiration de l'abonnement (ISO string ou Date), null si inconnue. */
  expiresAt: string | Date | null;
  /** Vrai quand l'abonnement est déjà considéré comme expiré/bloqué côté serveur. */
  isBlocked: boolean;
  /** Vrai quand la période en cours (ou terminée) est un essai gratuit. */
  isTrial?: boolean;
  /** Palier en cours (STANDARD = gratuit, renouvelable en un clic). */
  tier?: SubscriptionTier | null;
  /** Appelé une seule fois quand le compte à rebours atteint zéro (pour recharger le statut). */
  onExpired?: () => void;
};

function getLevel(msLeft: number | null, isBlocked: boolean): AlertLevel {
  if (isBlocked || (msLeft !== null && msLeft <= 0)) return "expired";
  if (msLeft === null) return "none";
  if (msLeft <= CRITICAL_MS) return "critical";
  if (msLeft <= WARNING_MS) return "warning";
  if (msLeft <= INFO_MS) return "info";
  return "none";
}

function plural(count: number, word: string) {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

/** "6 jours et 5 heures", "2 heures et 10 minutes", "42 minutes" */
function formatRemaining(ms: number) {
  const totalMinutes = Math.max(Math.ceil(ms / MINUTE), 1);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${plural(days, "jour")} et ${plural(hours, "heure")}` : plural(days, "jour");
  }
  if (hours > 0) {
    return minutes > 0 ? `${plural(hours, "heure")} et ${plural(minutes, "minute")}` : plural(hours, "heure");
  }
  return plural(minutes, "minute");
}

/** "07:42" */
function formatCountdown(ms: number) {
  const totalSeconds = Math.max(Math.ceil(ms / SECOND), 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

const STYLES: Record<Exclude<AlertLevel, "none">, string> = {
  info: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100",
  warning: "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-100",
  critical: "border-red-300 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-100",
  expired: "border-transparent bg-[#ffe8e8] text-ucao-red dark:bg-[#3a1a1c]",
};

export function SubscriptionAlert({ expiresAt, isBlocked, isTrial = false, tier = null, onExpired }: SubscriptionAlertProps) {
  const isFree = tier === "STANDARD" && !isTrial;
  const isPaid = (tier === "PREMIUM" || tier === "VIP") && !isTrial;
  const [renewing, setRenewing] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);

  async function renewFree() {
    setRenewing(true);
    setRenewError(null);
    const result = await claimFreeStandard();
    if (result.error) {
      setRenewing(false);
      setRenewError(result.error);
      return;
    }
    window.location.reload();
  }
  const parsed = expiresAt ? new Date(expiresAt).getTime() : Number.NaN;
  const expiresAtMs = Number.isNaN(parsed) ? null : parsed;

  const [now, setNow] = useState(() => Date.now());
  const firedRef = useRef(false);
  const onExpiredRef = useRef(onExpired);

  useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  const msLeft = expiresAtMs === null ? null : expiresAtMs - now;
  const level = getLevel(msLeft, isBlocked);

  // Une mise à jour par seconde seulement quand on approche des 30 dernières minutes,
  // sinon toutes les 30 secondes : suffisant pour les paliers de 7 jours et 3 jours.
  const nearCritical = msLeft !== null && msLeft > 0 && msLeft <= CRITICAL_MS + MINUTE;
  const tickMs = nearCritical ? SECOND : 30 * SECOND;

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs, expiresAtMs]);

  // Les navigateurs ralentissent les minuteurs des onglets en arrière-plan :
  // on resynchronise l'horloge dès que l'onglet redevient visible.
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  // Après un renouvellement, la date change : on réarme la notification d'expiration.
  useEffect(() => {
    firedRef.current = false;
  }, [expiresAtMs]);

  // Quand le compte à rebours atteint zéro, on prévient la page (une seule fois)
  // pour qu'elle recharge le statut de l'abonnement.
  useEffect(() => {
    if (msLeft !== null && msLeft <= 0 && !isBlocked && !firedRef.current) {
      firedRef.current = true;
      onExpiredRef.current?.();
    }
  }, [msLeft, isBlocked]);

  if (level === "none") return null;

  const remaining = msLeft !== null && msLeft > 0 ? formatRemaining(msLeft) : "";
  const expiryLabel =
    expiresAtMs !== null
      ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" }).format(new Date(expiresAtMs))
      : "";

  const paidHint = isPaid ? " Sans renouvellement, vous pourrez continuer gratuitement en STANDARD." : "";
  let title = "";
  let body: ReactNode = null;
  let icon: ReactNode = null;

  if (level === "info") {
    icon = <Clock3 size={18} className="shrink-0" />;
    if (isTrial) {
      title = "Votre essai gratuit se termine bientôt";
      body = `Votre essai gratuit se termine dans ${remaining} (le ${expiryLabel}). Pour garder vos produits et votre stand visibles, choisissez un abonnement avant cette date.`;
    } else if (isFree) {
      title = "Votre palier STANDARD arrive à échéance";
      body = `Votre palier STANDARD expire dans ${remaining} (le ${expiryLabel}). Renouvelez-le gratuitement en un clic pour 30 jours de plus : vos produits restent visibles.`;
    } else {
      title = "Votre abonnement arrive à échéance";
      body = `Votre abonnement expire dans ${remaining} (le ${expiryLabel}). À l'expiration, vos produits et votre stand seront masqués au public.${paidHint}`;
    }
  } else if (level === "warning") {
    icon = <Clock3 size={18} className="shrink-0" />;
    if (isTrial) {
      title = "Votre essai gratuit expire bientôt";
      body = `Votre essai se termine dans ${remaining}. Sans abonnement, vos produits et votre stand seront masqués au public. Ils sont conservés et redeviennent visibles dès que vous vous abonnez.`;
    } else if (isFree) {
      title = "Votre palier STANDARD expire bientôt";
      body = `Votre palier STANDARD expire dans ${remaining}. Renouvelez-le gratuitement maintenant, sinon vos produits seront masqués au public (ils restent conservés).`;
    } else {
      title = "Votre abonnement expire bientôt";
      body = `Votre abonnement expire dans ${remaining}. Sans renouvellement, vos produits et votre stand disparaîtront du catalogue et vos clients ne pourront plus les voir.${paidHint}`;
    }
  } else if (level === "critical") {
    icon = <AlertTriangle size={18} className="shrink-0 motion-safe:animate-pulse" />;
    title = isTrial ? "Dernières minutes de votre essai gratuit" : "Dernières minutes avant l'expiration";
    body = (
      <>
        <span aria-hidden="true">
          {isTrial ? "Votre essai se termine dans " : "Votre abonnement expire dans "}
          <strong className="tabular-nums">{formatCountdown(msLeft ?? 0)}</strong>.{" "}
        </span>
        <span className="sr-only">
          {isTrial ? "Votre essai se termine dans moins de 30 minutes. " : "Votre abonnement expire dans moins de 30 minutes. "}
        </span>
        {isTrial
          ? "Choisissez un abonnement maintenant pour que vos produits restent visibles."
          : isFree
            ? "Renouvelez gratuitement maintenant pour que vos produits restent visibles."
            : "Renouvelez maintenant pour que vos produits restent visibles."}
      </>
    );
  } else {
    icon = <Lock size={18} className="shrink-0" />;
    if (isTrial) {
      title = "Votre essai gratuit est terminé.";
      body = "Vos produits et votre stand sont masqués au public, mais ils sont conservés. Choisissez un abonnement pour les rendre de nouveau visibles.";
    } else if (isFree) {
      title = "Votre palier STANDARD a expiré.";
      body = "Vos produits sont masqués au public, mais ils sont conservés. Renouvelez gratuitement en un clic pour les rendre de nouveau visibles.";
    } else {
      title = "Votre abonnement a expiré.";
      body = `Vos produits et votre stand sont masqués publiquement. Renouvelez votre abonnement pour les rendre de nouveau visibles.${paidHint}`;
    }
  }

  return (
    <section className="container-ucao mt-5">
      <div
        role={level === "critical" || level === "expired" ? "alert" : "status"}
        className={`flex flex-wrap items-center gap-3 rounded-ucao border px-4 py-3 text-sm ${STYLES[level]}`}
      >
        {icon}
        <div className="min-w-0 flex-1">
          <p className="font-bold">{title}</p>
          <p className="mt-0.5 font-normal opacity-90">{body}</p>
          {renewError && <p className="mt-1 font-semibold">{renewError}</p>}
        </div>
        {isFree ? (
          <button className="btn btn-primary ml-auto min-h-9 px-3 text-xs" type="button" onClick={renewFree} disabled={renewing}>
            {renewing ? "Renouvellement..." : "Renouveler gratuitement"}
          </button>
        ) : (
          <a className="btn btn-primary ml-auto min-h-9 px-3 text-xs" href="/devenir-vendeur">
            {isTrial ? "Choisir un abonnement" : "Renouveler"}
          </a>
        )}
      </div>
    </section>
  );
}
