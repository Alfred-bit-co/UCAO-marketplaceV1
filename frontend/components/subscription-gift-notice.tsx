"use client";

import { useEffect, useState } from "react";
import { Crown } from "@/lib/icons";
import { createClient } from "@/lib/supabase";
import { acknowledgeSubscriptionGift, getPendingSubscriptionGift, type SubscriptionGift } from "@/lib/subscription-gift";
import { formatSubscriptionDate } from "@/lib/subscriptions";

// Une seule lecture par session de navigation : pas de nouvel appel à chaque changement de page.
let checkedForUser: string | null = null;

/**
 * Fenêtre « Félicitations ! » affichée au compte connecté quand un administrateur lui a offert
 * un abonnement : palier, date de début et date de fin, et un bouton « En profiter ».
 * Une fois le bouton cliqué, elle ne revient plus (la base garde la date de lecture).
 */
export function SubscriptionGiftNotice() {
  const [gift, setGift] = useState<SubscriptionGift | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;
    let active = true;

    async function check(userId: string | undefined) {
      if (!userId || checkedForUser === userId) return;
      checkedForUser = userId;
      const pending = await getPendingSubscriptionGift();
      if (active && pending) setGift(pending);
    }

    void supabase.auth.getUser().then(({ data }) => check(data.user?.id));
    const subscription = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        checkedForUser = null;
        setGift(null);
      } else if (event === "SIGNED_IN") {
        void check(session?.user.id);
      }
    }).data.subscription;

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!gift) return null;

  async function enjoy() {
    if (!gift) return;
    setBusy(true);
    await acknowledgeSubscriptionGift(gift.id);
    // Tableau de bord : c'est là que le vendeur ajoute ses produits avec son nouveau palier.
    window.location.href = "/dashboard";
  }

  const start = formatSubscriptionDate(gift.startsAt);
  const end = formatSubscriptionDate(gift.endsAt);

  return (
    <div
      className="fixed inset-0 z-[65] grid place-items-center bg-[#071426]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gift-notice-title"
      aria-describedby="gift-notice-text"
    >
      <div className="panel w-full max-w-md p-6 text-center shadow-2xl sm:p-7">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-100 text-amber-700 ring-1 ring-amber-300">
          <Crown size={26} aria-hidden="true" />
        </span>
        <h2 id="gift-notice-title" className="mt-4 text-2xl font-bold">
          Félicitations !
        </h2>
        <p id="gift-notice-text" className="mt-2 text-[15px] leading-relaxed text-ucao-muted dark:text-[#a8b8cc]">
          Vous avez reçu un abonnement <strong className="text-ucao-ink dark:text-white">{gift.tier}</strong>
          {start && end ? (
            <>
              , valide du <strong className="text-ucao-ink dark:text-white">{start}</strong> au{" "}
              <strong className="text-ucao-ink dark:text-white">{end}</strong>.
            </>
          ) : (
            "."
          )}
        </p>
        <button className="btn btn-primary mt-6 w-full" type="button" onClick={() => void enjoy()} disabled={busy} autoFocus>
          {busy ? "Un instant..." : "En profiter"}
        </button>
      </div>
    </div>
  );
}
