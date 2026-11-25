"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, MessageCircle, Save } from "@/lib/icons";
import { isPhoneGateExempt, needsPhone } from "@/lib/phone-gate";
import { createClient } from "@/lib/supabase";
import type { Profile } from "@/lib/types";
import { getCurrentProfile, signOut, updateProfile } from "@/lib/users";
import { normalizeWhatsAppNumber } from "@/lib/utils";

// Compte déjà vérifié (numéro présent) : plus aucune lecture du profil jusqu'à la prochaine connexion.
let checkedUserWithPhone: string | null = null;

/**
 * Fenêtre bloquante « Ajoutez votre numéro WhatsApp » : tout compte connecté sans numéro
 * (souvent créé avec Google) doit en donner un avant de continuer. Le numéro est enregistré
 * dans son propre profil, avec les mêmes contrôles que partout ailleurs (format, numéro déjà utilisé).
 */
export function PhoneRequiredGate() {
  const pathname = usePathname();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" || event === "SIGNED_IN") {
        checkedUserWithPhone = null;
        if (event === "SIGNED_OUT") setProfile(null);
      }
    }).data.subscription;
    return () => subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (isPhoneGateExempt(pathname) || checkedUserWithPhone) return;
    let active = true;
    void getCurrentProfile()
      .then((current) => {
        if (!active) return;
        if (current && !needsPhone(current)) checkedUserWithPhone = current.id;
        setProfile(needsPhone(current) ? current : null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pathname]);

  if (!profile || isPhoneGateExempt(pathname)) return null;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const normalized = normalizeWhatsAppNumber(phone);
    if (!normalized) {
      setError("Numéro invalide. Saisissez vos 8 chiffres (ex. 92 98 29 26), ou votre numéro complet avec l'indicatif de votre pays (ex. +229…).");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await updateProfile(profile.id, { phone: normalized });
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    checkedUserWithPhone = profile.id;
    setProfile(null);
  }

  async function leave() {
    await signOut();
    checkedUserWithPhone = null;
    window.location.href = "/";
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-[#071426]/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="phone-gate-title">
      <form className="panel w-full max-w-md p-6 shadow-2xl sm:p-7" onSubmit={save}>
        <span className="grid size-12 place-items-center rounded-full bg-ucao-success-soft text-ucao-success">
          <MessageCircle size={22} aria-hidden="true" />
        </span>
        <h2 id="phone-gate-title" className="mt-4 text-2xl font-bold">Une dernière étape</h2>
        <p className="mt-2 text-sm text-ucao-muted dark:text-[#a8b8cc]">
          Ajoutez votre numéro WhatsApp pour continuer. C&apos;est par là que les acheteurs et les vendeurs se contactent sur UCAO Marketplace.
        </p>
        <label className="mt-5 grid gap-1.5 text-sm font-medium">
          Numéro WhatsApp
          {/* Pas d'attribut pattern : « 92 98 29 26 » doit être accepté, la normalisation se fait à l'envoi. */}
          <input
            className="input-field"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="92 98 29 26"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            aria-describedby="phone-gate-help"
            required
            autoFocus
          />
          <span id="phone-gate-help" className="text-xs font-normal text-ucao-muted dark:text-[#a8b8cc]">
            Numéro togolais : vos 8 chiffres suffisent, on ajoute +228. Autre pays : écrivez l&apos;indicatif (ex. +229…).
          </span>
        </label>
        {error && <p className="notice notice-error mt-4" role="alert">{error}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button className="btn btn-ghost text-sm" type="button" onClick={() => void leave()} disabled={saving}>
            <LogOut size={16} aria-hidden="true" /> Se déconnecter
          </button>
          <button className="btn btn-primary" type="submit" disabled={saving}>
            <Save size={16} aria-hidden="true" /> {saving ? "Enregistrement..." : "Enregistrer"}
          </button>
        </div>
      </form>
    </div>
  );
}
