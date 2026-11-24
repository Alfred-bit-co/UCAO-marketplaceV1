"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Crown, Lock, MessageCircle, Search, Trash2, X } from "@/lib/icons";
import { grantSubscription } from "@/lib/admin";
import {
  USER_FILTERS,
  adminWhatsAppUrl,
  daysUntil,
  estimateGrantExpiry,
  expiryLabel,
  filterUsers,
  isValidGrantDays,
  type AdminUserOverview,
  type UserFilter,
} from "@/lib/admin-users";
import { formatSubscriptionDate } from "@/lib/subscriptions";
import type { SubscriptionTier } from "@/lib/types";
import type { DuplicateFlag } from "@/lib/trial";
import { cn } from "@/lib/utils";

const TIERS: SubscriptionTier[] = ["STANDARD", "PREMIUM", "VIP"];
const DURATION_PRESETS = [7, 14, 30];
const NOTE_MAX = 200;

const BADGE = "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide";
const TIER_BADGE: Record<string, string> = {
  VIP: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  PREMIUM: "bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]",
  STANDARD: "bg-ucao-navy-soft text-ucao-navy dark:bg-[#142b4a] dark:text-white",
};
const GREY_BADGE = "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300";
const SOURCE_BADGE: Record<string, { label: string; className: string }> = {
  paye: { label: "Payé", className: "bg-ucao-success-soft text-ucao-success" },
  offert: { label: "Offert", className: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300" },
  essai: { label: "Essai", className: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
  manuel: { label: "Manuel", className: GREY_BADGE },
  gratuit: { label: "Gratuit", className: "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300" },
};

export type ManagedUser = Pick<AdminUserOverview, "id" | "full_name" | "is_active" | "role">;

type Props = {
  users: AdminUserOverview[];
  duplicateFlags: Record<string, DuplicateFlag>;
  meId: string;
  onToggleSuspension: (user: ManagedUser) => void;
  onDelete: (user: ManagedUser) => void;
  /** Appelé après un abonnement offert avec succès (message de confirmation, puis rechargement). */
  onGranted: (message: string) => Promise<void> | void;
};

function displayName(user: Pick<AdminUserOverview, "full_name" | "email">): string {
  return user.full_name?.trim() || user.email || "Compte sans nom";
}

function TierBadge({ user }: { user: AdminUserOverview }) {
  if (user.subscription_tier && TIER_BADGE[user.subscription_tier]) {
    return <span className={cn(BADGE, TIER_BADGE[user.subscription_tier])}>{user.subscription_tier}</span>;
  }
  return <span className={cn(BADGE, GREY_BADGE)}>{user.role === "ADMIN" ? "Admin" : "Acheteur"}</span>;
}

function SourceBadge({ source }: { source: AdminUserOverview["subscription_source"] }) {
  const badge = source ? SOURCE_BADGE[source] : null;
  if (!badge) return <span className="text-ucao-muted">—</span>;
  return <span className={cn(BADGE, badge.className)}>{badge.label}</span>;
}

function Expiry({ date }: { date: string | null }) {
  if (!date) return <span className="text-ucao-muted">—</span>;
  const days = daysUntil(date);
  const label = expiryLabel(date);
  const expired = days !== null && days <= 0;
  return (
    <span className="whitespace-nowrap">
      <span className={expired ? "text-ucao-muted" : undefined}>{formatSubscriptionDate(date)}</span>{" "}
      <span className={cn("text-xs font-semibold", expired ? "text-ucao-muted" : days !== null && days <= 3 ? "text-ucao-red" : "text-ucao-muted")}>
        {label}
      </span>
    </span>
  );
}

function Card({ user }: { user: AdminUserOverview }) {
  if (user.account_type === "personnel") return <span className="text-ucao-muted" title="Personnel de l'UCAO : pas de carte d'étudiant">—</span>;
  return user.has_student_card ? (
    <span className="font-bold text-ucao-success" title="Carte envoyée">✓</span>
  ) : (
    <span className="font-bold text-ucao-red" title="Pas de carte">✗</span>
  );
}

function Signup({ user }: { user: AdminUserOverview }) {
  return (
    <span className="whitespace-nowrap">
      {user.signup_provider === "google" ? "Google" : "E-mail"}
      <span className="block text-xs text-ucao-muted">{formatSubscriptionDate(user.created_at)}</span>
    </span>
  );
}

function StatusBadges({ user, flag }: { user: AdminUserOverview; flag?: DuplicateFlag }) {
  return (
    <>
      {user.is_active === false && <span className={cn(BADGE, "bg-ucao-red-soft text-ucao-red")}>Suspendu</span>}
      {flag && (
        <span
          title={flag.strong ? "Même téléphone, e-mail ou carte qu'un compte plus ancien" : "Même nom, filière et niveau qu'un compte plus ancien"}
          className={cn(BADGE, flag.strong ? "bg-ucao-red-soft text-ucao-red" : "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100")}
        >
          Doublon{flag.strong ? "" : " ?"}
        </span>
      )}
      {user.abandoned_payment_at && (
        <span
          className={cn(BADGE, "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300")}
          title={`Paiement commencé le ${formatSubscriptionDate(user.abandoned_payment_at)}, jamais terminé`}
        >
          Paiement abandonné
        </span>
      )}
    </>
  );
}

export function AdminUsersTable({ users, duplicateFlags, meId, onToggleSuspension, onDelete, onGranted }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>("tous");
  const [menu, setMenu] = useState<{ user: AdminUserOverview; top: number; right: number } | null>(null);
  const [grantFor, setGrantFor] = useState<AdminUserOverview | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visible = useMemo(() => filterUsers(users, filter, search, duplicateFlags), [users, filter, search, duplicateFlags]);

  // Le menu « ⋯ » est en position fixe (il ne doit pas être coupé par le défilement du tableau) :
  // on le ferme au défilement, au redimensionnement, à Échap ou en cliquant ailleurs.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  function openMenu(user: AdminUserOverview, button: HTMLButtonElement) {
    if (menu?.user.id === user.id) {
      setMenu(null);
      return;
    }
    const rect = button.getBoundingClientRect();
    setMenu({ user, top: rect.bottom + 6, right: Math.max(window.innerWidth - rect.right, 8) });
  }

  function actionsButton(user: AdminUserOverview) {
    return (
      <button
        className="grid size-9 place-items-center rounded-ucao text-lg font-bold leading-none text-ucao-muted transition hover:bg-ucao-soft hover:text-ucao-ink dark:hover:bg-[#1b2d47] dark:hover:text-white"
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu?.user.id === user.id}
        aria-label={`Actions pour ${displayName(user)}`}
        onClick={(event) => openMenu(user, event.currentTarget)}
      >
        ⋯
      </button>
    );
  }

  const menuUser = menu?.user;
  const whatsappUrl = menuUser ? adminWhatsAppUrl(menuUser) : null;
  // Pas d'abonnement offert à un compte ADMIN, ni à soi-même.
  const canGrant = Boolean(menuUser && menuUser.role !== "ADMIN" && menuUser.id !== meId);
  const canSuspend = Boolean(menuUser && menuUser.id !== meId && menuUser.role !== "ADMIN");
  const canDelete = Boolean(menuUser && menuUser.id !== meId);
  const menuItem = "flex w-full items-center gap-2.5 rounded-ucao px-3 py-2 text-left text-sm font-medium transition hover:bg-ucao-soft dark:hover:bg-[#1b2d47]";

  return (
    <article className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ucao-line p-5 dark:border-[#263d5c]">
        <div>
          <p className="eyebrow">Comptes</p>
          <h2 className="text-2xl font-bold">Utilisateurs</h2>
        </div>
        <label className="relative w-full min-w-[230px] sm:w-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-ucao-muted" size={16} />
          <span className="sr-only">Rechercher</span>
          <input className="input-field min-h-10 py-2 pl-9 text-sm" type="search" placeholder="Nom, e-mail ou téléphone" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-ucao-line px-5 py-3 dark:border-[#263d5c]">
        {USER_FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={filter === item.key}
            onClick={() => setFilter(item.key)}
            className={cn(
              "min-h-8 rounded-full border px-3 text-xs font-semibold transition",
              filter === item.key
                ? "border-ucao-red bg-ucao-red text-white"
                : "border-ucao-line text-ucao-muted hover:border-ucao-red hover:text-ucao-red dark:border-[#263d5c]",
            )}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto text-xs font-medium text-ucao-muted" aria-live="polite">
          {visible.length} résultat{visible.length > 1 ? "s" : ""}
        </span>
      </div>

      {/* Téléphone : une carte par utilisateur */}
      <ul className="max-h-[560px] space-y-2 overflow-auto p-3 md:hidden">
        {visible.map((user) => (
          <li key={user.id} className="rounded-ucao border border-ucao-line p-3 dark:border-[#263d5c]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{displayName(user)}</p>
                <p className="truncate text-xs text-ucao-muted">{user.email}</p>
              </div>
              {actionsButton(user)}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <TierBadge user={user} />
              <SourceBadge source={user.subscription_source} />
              <StatusBadges user={user} flag={duplicateFlags[user.id]} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div><dt className="text-xs text-ucao-muted">Expire le</dt><dd><Expiry date={user.subscription_expires_at} /></dd></div>
              <div><dt className="text-xs text-ucao-muted">Téléphone</dt><dd className="truncate">{user.phone || "—"}</dd></div>
              <div><dt className="text-xs text-ucao-muted">Carte</dt><dd><Card user={user} /></dd></div>
              <div><dt className="text-xs text-ucao-muted">Inscription</dt><dd><Signup user={user} /></dd></div>
            </dl>
          </li>
        ))}
      </ul>

      {/* Ordinateur : vrai tableau */}
      <div className="hidden max-h-[560px] overflow-auto md:block">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead className="sticky top-0 z-10 bg-white text-xs uppercase tracking-wide text-ucao-muted dark:bg-[#10233b]">
            <tr className="border-b border-ucao-line dark:border-[#263d5c]">
              <th className="px-4 py-3 font-semibold">Nom</th>
              <th className="px-3 py-3 font-semibold">Palier</th>
              <th className="px-3 py-3 font-semibold">Expire le</th>
              <th className="px-3 py-3 font-semibold">Origine</th>
              <th className="px-3 py-3 font-semibold">Téléphone</th>
              <th className="px-3 py-3 text-center font-semibold">Carte</th>
              <th className="px-3 py-3 font-semibold">Inscription</th>
              <th className="px-3 py-3 text-right font-semibold"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((user) => (
              <tr key={user.id} className="border-b border-ucao-line align-top transition hover:bg-ucao-soft/60 dark:border-[#263d5c] dark:hover:bg-[#132238]">
                <td className="max-w-[260px] px-4 py-3">
                  <p className="truncate font-medium">{displayName(user)}</p>
                  <p className="truncate text-xs text-ucao-muted">{user.email}</p>
                  <div className="mt-1 flex flex-wrap gap-1"><StatusBadges user={user} flag={duplicateFlags[user.id]} /></div>
                </td>
                <td className="px-3 py-3"><TierBadge user={user} /></td>
                <td className="px-3 py-3"><Expiry date={user.subscription_expires_at} /></td>
                <td className="px-3 py-3"><SourceBadge source={user.subscription_source} /></td>
                <td className="whitespace-nowrap px-3 py-3">{user.phone || <span className="text-ucao-muted">—</span>}</td>
                <td className="px-3 py-3 text-center"><Card user={user} /></td>
                <td className="px-3 py-3"><Signup user={user} /></td>
                <td className="px-3 py-3 text-right">{actionsButton(user)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && <p className="p-5 text-sm font-medium text-ucao-muted">Aucun utilisateur ne correspond.</p>}

      {menu && menuUser && (
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-50 w-60 rounded-ucao border border-ucao-line bg-white p-1.5 shadow-2xl dark:border-[#263d5c] dark:bg-[#10233b]"
          style={{ top: menu.top, right: menu.right }}
        >
          {canGrant && (
            <button role="menuitem" type="button" className={menuItem} onClick={() => { setMenu(null); setGrantFor(menuUser); }}>
              <Crown size={16} aria-hidden="true" /> Offrir un abonnement
            </button>
          )}
          {whatsappUrl && (
            <a role="menuitem" className={menuItem} href={whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(null)}>
              <MessageCircle size={16} aria-hidden="true" /> Écrire sur WhatsApp
            </a>
          )}
          {canSuspend && (
            <button role="menuitem" type="button" className={menuItem} onClick={() => { setMenu(null); onToggleSuspension(menuUser); }}>
              {menuUser.is_active === false ? <CheckCircle2 size={16} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}
              {menuUser.is_active === false ? "Réactiver le compte" : "Suspendre le compte"}
            </button>
          )}
          {canDelete && (
            <button role="menuitem" type="button" className={cn(menuItem, "text-ucao-red hover:bg-ucao-red-soft")} onClick={() => { setMenu(null); onDelete(menuUser); }}>
              <Trash2 size={16} aria-hidden="true" /> Supprimer le compte
            </button>
          )}
          {!canGrant && !whatsappUrl && !canSuspend && !canDelete && (
            <p className="px-3 py-2 text-sm text-ucao-muted">Aucune action disponible pour ce compte.</p>
          )}
        </div>
      )}

      {grantFor && <GrantDialog user={grantFor} onClose={() => setGrantFor(null)} onGranted={onGranted} />}
    </article>
  );
}

function GrantDialog({ user, onClose, onGranted }: { user: AdminUserOverview; onClose: () => void; onGranted: Props["onGranted"] }) {
  const [tier, setTier] = useState<SubscriptionTier>(
    user.subscription_tier && TIERS.includes(user.subscription_tier) ? user.subscription_tier : "STANDARD",
  );
  const [preset, setPreset] = useState<number | "custom">(30);
  const [customDays, setCustomDays] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days = preset === "custom" ? Number(customDays) : preset;
  const validDays = isValidGrantDays(days);
  const name = displayName(user);
  const estimate = validDays ? formatSubscriptionDate(estimateGrantExpiry(user, tier, days).toISOString()) : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!validDays) {
      setError("La durée doit être un nombre entier entre 1 et 90 jours.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await grantSubscription(user.id, tier, days, note);
    if (result.error) {
      setBusy(false);
      setError(result.error);
      return;
    }
    const until = formatSubscriptionDate(result.expiresAt) ?? estimate;
    await onGranted(`Abonnement offert : ${name} est en ${tier} jusqu'au ${until}.`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#071426]/65 p-4" role="dialog" aria-modal="true" aria-labelledby="grant-title">
      <form className="panel w-full max-w-md p-6 shadow-2xl" onSubmit={submit}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Abonnement offert</p>
            <h2 id="grant-title" className="mt-1 text-2xl font-bold">Offrir un abonnement</h2>
          </div>
          <button className="grid size-9 place-items-center rounded-ucao text-ucao-muted hover:bg-ucao-soft dark:hover:bg-[#1b2d47]" type="button" onClick={onClose} disabled={busy} aria-label="Fermer">
            <X size={16} />
          </button>
        </div>
        <p className="mt-2 text-sm text-ucao-muted">Pour <strong className="text-ucao-ink dark:text-white">{name}</strong>. Aucun paiement n&apos;est demandé.</p>

        <fieldset className="mt-5">
          <legend className="text-sm font-semibold">Palier</legend>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {TIERS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={tier === item}
                onClick={() => setTier(item)}
                className={cn("min-h-10 rounded-ucao border text-sm font-bold transition", tier === item ? "border-ucao-red bg-ucao-red text-white" : "border-ucao-line hover:border-ucao-red dark:border-[#263d5c]")}
              >
                {item}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-5">
          <legend className="text-sm font-semibold">Durée</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {DURATION_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={preset === value}
                onClick={() => setPreset(value)}
                className={cn("min-h-10 rounded-ucao border px-4 text-sm font-semibold transition", preset === value ? "border-ucao-red bg-ucao-red text-white" : "border-ucao-line hover:border-ucao-red dark:border-[#263d5c]")}
              >
                {value} jours
              </button>
            ))}
            <button
              type="button"
              aria-pressed={preset === "custom"}
              onClick={() => setPreset("custom")}
              className={cn("min-h-10 rounded-ucao border px-4 text-sm font-semibold transition", preset === "custom" ? "border-ucao-red bg-ucao-red text-white" : "border-ucao-line hover:border-ucao-red dark:border-[#263d5c]")}
            >
              Autre
            </button>
          </div>
          {preset === "custom" && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                className="input-field min-h-10 w-24 py-2"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={customDays}
                onChange={(event) => setCustomDays(event.target.value.replace(/\D/g, "").slice(0, 2))}
                placeholder="1-90"
                aria-label="Nombre de jours (1 à 90)"
                autoFocus
              />
              jours (1 à 90)
            </label>
          )}
        </fieldset>

        <label className="mt-5 grid gap-1.5 text-sm font-semibold">
          Note (facultative)
          <textarea className="textarea-field min-h-20 text-sm font-normal" maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex. Partenaire du lancement" />
          <span className="text-right text-xs font-normal text-ucao-muted">{note.length}/{NOTE_MAX}</span>
        </label>

        <p className="notice mt-4" role="status">
          {estimate ? <><strong>{name}</strong> passera en <strong>{tier}</strong> jusqu&apos;au <strong>{estimate}</strong> (date estimée).</> : "Choisissez une durée entre 1 et 90 jours."}
        </p>
        {error && <p className="notice notice-error mt-3" role="alert">{error}</p>}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>Annuler</button>
          <button className="btn btn-primary" type="submit" disabled={busy || !validDays}>
            <Crown size={16} aria-hidden="true" /> {busy ? "Enregistrement..." : "Offrir l'abonnement"}
          </button>
        </div>
      </form>
    </div>
  );
}
