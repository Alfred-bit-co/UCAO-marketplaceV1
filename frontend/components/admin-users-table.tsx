"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCircle2, Crown, Lock, MessageCircle, Search, Trash2, X } from "@/lib/icons";
import { Avatar, CARD, Chip, SOFT } from "@/components/admin/admin-ui";
import { grantSubscription } from "@/lib/admin";
import {
  USER_FILTERS,
  adminWhatsAppUrl,
  daysUntil,
  estimateGrantExpiry,
  expiryLabel,
  filterUsers,
  formatPhone,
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

const BADGE = "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium";
const DOT = "size-1.5 shrink-0 rounded-full";
const TIER_BADGE: Record<string, { label: string; className: string; dot: string }> = {
  VIP: { label: "VIP", className: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300", dot: "bg-amber-500" },
  PREMIUM: { label: "Premium", className: "bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]", dot: "bg-ucao-red dark:bg-[#ff9aa0]" },
  STANDARD: { label: "Standard", className: "bg-ucao-navy-soft text-ucao-navy dark:bg-[#142b4a] dark:text-white", dot: "bg-ucao-navy dark:bg-white" },
};
const GREY_BADGE = "bg-[#f1ece4] text-ucao-muted dark:bg-white/10 dark:text-slate-300";
const SOURCE_BADGE: Record<string, { label: string; className: string; dot: string }> = {
  paye: { label: "Payé", className: "bg-ucao-success-soft text-ucao-success dark:bg-[#12352a]", dot: "bg-ucao-success" },
  offert: { label: "Offert", className: "bg-violet-50 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300", dot: "bg-violet-500" },
  essai: { label: "Essai", className: "bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300", dot: "bg-sky-500" },
  manuel: { label: "Manuel", className: GREY_BADGE, dot: "bg-slate-400" },
  gratuit: { label: "Gratuit", className: "bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300", dot: "bg-teal-500" },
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
  /** Filtre choisi à l'ouverture (ex. depuis un raccourci du tableau de bord). */
  initialFilter?: UserFilter;
};

function displayName(user: Pick<AdminUserOverview, "full_name" | "email">): string {
  return user.full_name?.trim() || user.email || "Compte sans nom";
}

function TierBadge({ user }: { user: AdminUserOverview }) {
  const tier = user.subscription_tier ? TIER_BADGE[user.subscription_tier] : null;
  if (tier) {
    return <span className={cn(BADGE, tier.className)}><span className={cn(DOT, tier.dot)} />{tier.label}</span>;
  }
  return <span className={cn(BADGE, GREY_BADGE)}>{user.role === "ADMIN" ? "Admin" : "Acheteur"}</span>;
}

function SourceBadge({ source }: { source: AdminUserOverview["subscription_source"] }) {
  const badge = source ? SOURCE_BADGE[source] : null;
  if (!badge) return <span className="text-ucao-muted/70">—</span>;
  return <span className={cn(BADGE, badge.className)}><span className={cn(DOT, badge.dot)} />{badge.label}</span>;
}

function Expiry({ date }: { date: string | null }) {
  if (!date) return <span className="text-ucao-muted/70">—</span>;
  const days = daysUntil(date);
  const label = expiryLabel(date);
  const expired = days !== null && days <= 0;
  const urgent = !expired && days !== null && days <= 3;
  return (
    <span className="block whitespace-nowrap">
      <span className={cn("block text-sm", expired ? "text-ucao-muted line-through decoration-ucao-muted/40" : "font-medium")}>{formatSubscriptionDate(date)}</span>
      <span className={cn("mt-0.5 inline-block text-xs", expired ? "text-ucao-muted" : urgent ? "font-semibold text-ucao-red dark:text-[#ff9aa0]" : "text-ucao-muted dark:text-[#a8b8cc]")}>
        {label}
      </span>
    </span>
  );
}

function Card({ user }: { user: AdminUserOverview }) {
  if (user.account_type === "personnel") return <span className="text-xs text-ucao-muted" title="Personnel de l'UCAO : pas de carte d'étudiant">Personnel</span>;
  return user.has_student_card ? (
    <span className="inline-grid size-7 place-items-center rounded-full bg-ucao-success-soft text-ucao-success dark:bg-[#12352a]" title="Carte envoyée" aria-label="Carte envoyée"><Check size={14} /></span>
  ) : (
    <span className="inline-grid size-7 place-items-center rounded-full bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]" title="Pas de carte" aria-label="Pas de carte"><X size={14} /></span>
  );
}

function Signup({ user }: { user: AdminUserOverview }) {
  return (
    <span className="block whitespace-nowrap">
      <span className="block text-sm">{user.signup_provider === "google" ? "Google" : "E-mail"}</span>
      <span className="mt-0.5 block text-xs text-ucao-muted dark:text-[#a8b8cc]">{formatSubscriptionDate(user.created_at)}</span>
    </span>
  );
}

function StatusBadges({ user, flag }: { user: AdminUserOverview; flag?: DuplicateFlag }) {
  return (
    <>
      {user.is_active === false && <span className={cn(BADGE, "bg-ucao-red text-white")}>Suspendu</span>}
      {flag && (
        <span
          title={flag.strong ? "Même téléphone, e-mail ou carte qu'un compte plus ancien" : "Même nom, filière et niveau qu'un compte plus ancien"}
          className={cn(BADGE, flag.strong ? "bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]" : "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100")}
        >
          Doublon{flag.strong ? "" : " ?"}
        </span>
      )}
      {user.abandoned_payment_at && (
        <span
          className={cn(BADGE, "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300")}
          title={`Paiement commencé le ${formatSubscriptionDate(user.abandoned_payment_at)}, jamais terminé`}
        >
          <span className={cn(DOT, "bg-orange-500")} />Paiement abandonné
        </span>
      )}
    </>
  );
}

export function AdminUsersTable({ users, duplicateFlags, meId, onToggleSuspension, onDelete, onGranted, initialFilter = "tous" }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>(initialFilter);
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
        className="grid size-9 place-items-center rounded-full text-lg font-bold leading-none text-ucao-muted transition hover:bg-[#f1ece4] hover:text-ucao-ink dark:hover:bg-white/10 dark:hover:text-white"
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
  const menuItem = "flex w-full items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-left text-sm font-medium transition hover:bg-[#f5f1ea] dark:hover:bg-white/5";

  return (
    <article className={cn(CARD, "overflow-hidden")}>
      <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-6 sm:px-7">
        <div>
          <h2 className="text-xl font-semibold">Utilisateurs</h2>
          <p className="mt-1 text-sm text-ucao-muted dark:text-[#a8b8cc]">{users.length} compte{users.length > 1 ? "s" : ""} au total</p>
        </div>
        <label className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ucao-muted" size={16} />
          <span className="sr-only">Rechercher</span>
          <input
            className="min-h-11 w-full rounded-full border border-black/10 bg-white py-2 pl-10 pr-4 text-sm outline-none transition focus:border-ucao-navy dark:border-white/10 dark:bg-[#132238]"
            type="search"
            placeholder="Nom, e-mail ou téléphone"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

      <div className="mt-4 flex items-center gap-1.5 overflow-x-auto px-5 pb-4 [scrollbar-width:none] sm:px-7">
        {USER_FILTERS.map((item) => (
          <Chip key={item.key} active={filter === item.key} onClick={() => setFilter(item.key)} count={filterUsers(users, item.key, "", duplicateFlags).length}>
            {item.label}
          </Chip>
        ))}
        <span className="ml-auto shrink-0 pl-3 text-xs font-medium text-ucao-muted" aria-live="polite">
          {visible.length} résultat{visible.length > 1 ? "s" : ""}
        </span>
      </div>

      {/* Téléphone : une carte par utilisateur */}
      <ul className="max-h-[640px] space-y-2.5 overflow-auto px-3 pb-4 md:hidden">
        {visible.map((user) => (
          <li key={user.id} className={cn("rounded-[22px] p-4", SOFT)}>
            <div className="flex items-start gap-3">
              <Avatar name={displayName(user)} className="bg-white dark:bg-[#0f2036]" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{displayName(user)}</p>
                <p className="truncate text-xs text-ucao-muted">{user.email}</p>
              </div>
              {actionsButton(user)}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <TierBadge user={user} />
              <SourceBadge source={user.subscription_source} />
              <StatusBadges user={user} flag={duplicateFlags[user.id]} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 rounded-[16px] bg-white p-3 text-sm dark:bg-[#0f2036]">
              <div><dt className="text-xs text-ucao-muted">Expire le</dt><dd><Expiry date={user.subscription_expires_at} /></dd></div>
              <div><dt className="text-xs text-ucao-muted">Téléphone</dt><dd className="truncate">{user.phone ? formatPhone(user.phone) : "—"}</dd></div>
              <div><dt className="text-xs text-ucao-muted">Carte</dt><dd><Card user={user} /></dd></div>
              <div><dt className="text-xs text-ucao-muted">Inscription</dt><dd><Signup user={user} /></dd></div>
            </dl>
          </li>
        ))}
      </ul>

      {/* Ordinateur : tableau */}
      <div className="hidden max-h-[640px] overflow-auto border-t border-black/[0.05] md:block dark:border-white/[0.06]">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="sticky top-0 z-10 bg-white/95 text-[11px] uppercase tracking-[0.08em] text-ucao-muted backdrop-blur dark:bg-[#0f2036]/95">
            <tr>
              <th className="py-3.5 pl-7 pr-3 font-medium">Utilisateur</th>
              <th className="px-3 py-3.5 font-medium">Palier</th>
              <th className="px-3 py-3.5 font-medium">Expiration</th>
              <th className="px-3 py-3.5 font-medium">Origine</th>
              <th className="px-3 py-3.5 font-medium">Téléphone</th>
              <th className="px-3 py-3.5 text-center font-medium">Carte</th>
              <th className="px-3 py-3.5 font-medium">Inscription</th>
              <th className="py-3.5 pl-3 pr-7 text-right font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {visible.map((user) => (
              <tr key={user.id} className={cn("align-middle transition hover:bg-[#faf7f2] dark:hover:bg-white/[0.03]", user.is_active === false && "opacity-70")}>
                <td className="max-w-[300px] py-4 pl-7 pr-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={displayName(user)} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{displayName(user)}</p>
                      <p className="truncate text-xs text-ucao-muted dark:text-[#a8b8cc]">{user.email}</p>
                      {(user.is_active === false || duplicateFlags[user.id] || user.abandoned_payment_at) && (
                        <div className="mt-1.5 flex flex-wrap gap-1"><StatusBadges user={user} flag={duplicateFlags[user.id]} /></div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-4"><TierBadge user={user} /></td>
                <td className="px-3 py-4"><Expiry date={user.subscription_expires_at} /></td>
                <td className="px-3 py-4"><SourceBadge source={user.subscription_source} /></td>
                <td className="whitespace-nowrap px-3 py-4 tabular-nums">{user.phone ? formatPhone(user.phone) : <span className="text-ucao-muted/70">—</span>}</td>
                <td className="px-3 py-4 text-center"><Card user={user} /></td>
                <td className="px-3 py-4"><Signup user={user} /></td>
                <td className="py-4 pl-3 pr-7 text-right">{actionsButton(user)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && <p className="px-7 pb-7 text-sm font-medium text-ucao-muted">Aucun utilisateur ne correspond.</p>}

      {menu && menuUser && (
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-50 w-64 rounded-[20px] border border-black/[0.06] bg-white p-1.5 shadow-[0_24px_48px_-20px_rgba(30,42,110,0.45)] dark:border-white/10 dark:bg-[#0f2036]"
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
