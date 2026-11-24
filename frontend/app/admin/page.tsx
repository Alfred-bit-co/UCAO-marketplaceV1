"use client";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Globe2,
  HandCoins,
  IdCard,
  MessageSquareQuote,
  Moon,
  Package,
  Shield,
  ShieldAlert,
  Store,
  Sun,
  Trash2,
  UserRound,
  Users,
  UsersRound,
  X,
} from "@/lib/icons";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminCharts } from "@/components/admin-charts";
import { PageShell } from "@/components/page-shell";
import { AdminSkeleton } from "@/components/skeletons";
import { Stars } from "@/components/testimonials";
import { useTheme } from "@/components/theme-provider";
import {
  deleteUserAccount,
  getAdminStats,
  getAdminUsersOverview,
  getMonthlyUserSignups,
  getProductPublishByMonth,
  getSubscriptionTierDistribution,
  getUsersByRole,
  getVendorSignupsByMonth,
  setUserSuspension,
} from "@/lib/admin";
import type { AdminStats } from "@/lib/admin";
import { expiresWithin, isActiveVendor, totalCollected, type AdminUserOverview, type UserFilter } from "@/lib/admin-users";
import { AdminUsersTable, type ManagedUser } from "@/components/admin-users-table";
import { AdminClubs } from "@/components/admin-clubs";
import { AdminTeam } from "@/components/admin-team";
import { ActivityHistory, ActivityInbox, LiveActivityChart } from "@/components/admin/admin-activity";
import {
  Avatar,
  CARD,
  Delta,
  ICON_BUTTON,
  LiveDot,
  PILL_GHOST,
  PILL_PRIMARY,
  PillTabs,
  SOFT,
  ADMIN_PAGE_BG,
} from "@/components/admin/admin-ui";
import { countInWindows, getActivityLog, mergeActivity, percentChange, subscribeToActivity, type ActivityEvent, type LiveStatus } from "@/lib/activity";
import { amIAdmin } from "@/lib/admin-team";
import { deleteReviewForAdmin, getAllReviewsForAdmin, getReviewStats, updateReviewStatus } from "@/lib/reviews";
import type { PlatformReview } from "@/lib/reviews";
import { deleteStandForAdmin, getAllStandsForAdmin, updateStandStatus } from "@/lib/stands";
import { getPendingVerifications, getStudentIdSignedUrl, setVerificationStatus } from "@/lib/verification";
import type { Profile, Stand, SubscriptionTier } from "@/lib/types";
import { getCurrentProfile } from "@/lib/users";
import { cn } from "@/lib/utils";
import { AdminVerifications } from "@/components/admin-verifications";
import { getDuplicateFlags } from "@/lib/trial";
import type { DuplicateFlag } from "@/lib/trial";

type Tab = "dashboard" | "users" | "moderation" | "clubs" | "history";

// Messages de confirmation (affichés en vert, pas en rouge).
const SUCCESS_PREFIXES = ["Le compte", "Abonnement offert"];
// La photo n'est affichée que pour le compte d'Alfred ; les autres administrateurs gardent leurs initiales.
const OWNER_PHOTO_EMAIL = "alfredayitou@gmail.com";
// Actualisation automatique : 30 s sans temps réel, 2 min en filet de sécurité quand il fonctionne.
const POLL_MS = 30_000;
const SAFETY_POLL_MS = 120_000;
const HISTORY_PAGE = 200;
const HIDE_AMOUNTS_KEY = "ucao-admin-hide-amounts";
const MASKED_AMOUNT = "*****";

const TIER_TILES: { tier: SubscriptionTier; label: string }[] = [
  { tier: "STANDARD", label: "Standard" },
  { tier: "PREMIUM", label: "Premium" },
  { tier: "VIP", label: "VIP" },
];

function todayLabel(): string {
  const label = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lome" }).format(new Date());
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatFcfa(value: number): string {
  return `${value.toLocaleString("fr-FR")} FCFA`;
}

export default function AdminPage() {
  const { theme, toggleTheme } = useTheme();
  const [me, setMe] = useState<Profile | null>(null);
  // Propriétaire (rôle ADMIN) ou administrateur nommé (permission donnée par la base).
  const [hasAdminAccess, setHasAdminAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [usersFilter, setUsersFilter] = useState<UserFilter>("tous");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [signups, setSignups] = useState<Awaited<ReturnType<typeof getVendorSignupsByMonth>>>([]);
  const [productPublishes, setProductPublishes] = useState<Awaited<ReturnType<typeof getProductPublishByMonth>>>([]);
  const [userSignups, setUserSignups] = useState<Awaited<ReturnType<typeof getMonthlyUserSignups>>>([]);
  const [roles, setRoles] = useState<Awaited<ReturnType<typeof getUsersByRole>>>([]);
  const [tiers, setTiers] = useState<Awaited<ReturnType<typeof getSubscriptionTierDistribution>>>([]);
  const [stands, setStands] = useState<Stand[]>([]);
  const [users, setUsers] = useState<AdminUserOverview[]>([]);
  const [verifications, setVerifications] = useState<Profile[]>([]);
  const [duplicateFlags, setDuplicateFlags] = useState<Record<string, DuplicateFlag>>({});
  const [reviews, setReviews] = useState<PlatformReview[]>([]);
  const [reviewStats, setReviewStats] = useState({ total: 0, approved: 0, pending: 0, rejected: 0 });
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [accountPendingDeletion, setAccountPendingDeletion] = useState<ManagedUser | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  // Journal d'activité et temps réel
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [activityUnavailable, setActivityUnavailable] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("connecting");
  const [lastSync, setLastSync] = useState<Date | null>(null);
  // Montant encaissé masqué (« ***** ») : préférence gardée dans ce navigateur seulement.
  const [hideAmounts, setHideAmounts] = useState(false);

  useEffect(() => {
    try {
      setHideAmounts(window.localStorage.getItem(HIDE_AMOUNTS_KEY) === "1");
    } catch {
      // Stockage indisponible (navigation privée…) : montant affiché.
    }
  }, []);

  function toggleHideAmounts() {
    setHideAmounts((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(HIDE_AMOUNTS_KEY, next ? "1" : "0");
      } catch {
        // Préférence non mémorisée : elle s'applique quand même jusqu'au rechargement.
      }
      return next;
    });
  }
  const refreshTimer = useRef<number | null>(null);

  const refreshAll = useCallback(async (silent = false) => {
    const failed: string[] = [];
    function pick<T>(result: PromiseSettledResult<T>, label: string, fallback: T): T {
      if (result.status === "fulfilled") return result.value;
      console.error(`ADMIN LOAD ERROR (${label}):`, result.reason);
      failed.push(label);
      return fallback;
    }
    const [statsR, signupsR, productsR, userSignupsR, rolesR, tiersR, standsR, usersR, verificationsR, reviewsR, reviewStatsR, flagsR] = await Promise.allSettled([
      getAdminStats(), getVendorSignupsByMonth(), getProductPublishByMonth(), getMonthlyUserSignups(), getUsersByRole(), getSubscriptionTierDistribution(), getAllStandsForAdmin(), getAdminUsersOverview(), getPendingVerifications(), getAllReviewsForAdmin(), getReviewStats(), getDuplicateFlags(),
    ]);
    // En cas d'échec passager, on garde les derniers chiffres affichés plutôt que de les effacer.
    const nextStats = pick<AdminStats | null>(statsR, "statistiques", null);
    if (nextStats) setStats(nextStats);
    setSignups(pick(signupsR, "inscriptions vendeurs", []));
    setProductPublishes(pick(productsR, "publications", []));
    setUserSignups(pick(userSignupsR, "inscriptions", []));
    setRoles(pick(rolesR, "rôles", []));
    setTiers(pick(tiersR, "paliers", []));
    setStands(pick(standsR, "stands", []));
    if (usersR.status === "fulfilled") setUsers(usersR.value);
    else pick(usersR, "utilisateurs", []);
    setVerifications(pick(verificationsR, "vérifications", []));
    const reviewsResult = pick(reviewsR, "avis", { reviews: [] as PlatformReview[], error: "chargement impossible" });
    setReviews(reviewsResult.reviews);
    setReviewStats(pick(reviewStatsR, "statistiques des avis", { total: 0, approved: 0, pending: 0, rejected: 0 }));
    setDuplicateFlags(pick(flagsR, "doublons", {}));
    setLastSync(new Date());
    // Actualisation automatique : pas de bandeau d'erreur à chaque passage.
    if (silent) return;
    if (failed.length > 0) setActionMessage(`Certaines données n'ont pas pu être chargées : ${failed.join(", ")}.`);
    else if (reviewsResult.error) setActionMessage(`Avis : ${reviewsResult.error}`);
  }, []);

  const loadActivity = useCallback(async () => {
    const result = await getActivityLog({ limit: HISTORY_PAGE });
    setActivityUnavailable(result.unavailable);
    setActivityError(result.error);
    if (!result.unavailable && !result.error) {
      setEvents(result.events);
      setHasMoreHistory(result.events.length === HISTORY_PAGE);
    }
  }, []);

  async function loadMoreHistory() {
    const oldest = events[events.length - 1];
    if (!oldest) return;
    setLoadingMoreHistory(true);
    const result = await getActivityLog({ limit: HISTORY_PAGE, before: oldest.created_at });
    setLoadingMoreHistory(false);
    if (result.error) {
      setActivityError(result.error);
      return;
    }
    setEvents((current) => {
      const known = new Set(current.map((event) => event.id));
      return [...current, ...result.events.filter((event) => !known.has(event.id))];
    });
    setHasMoreHistory(result.events.length === HISTORY_PAGE);
  }

  useEffect(() => {
    void (async () => {
      try {
        const profile = await getCurrentProfile();
        setMe(profile);
        const allowed = profile?.role === "ADMIN" || (profile ? await amIAdmin() : false);
        setHasAdminAccess(allowed);
        if (allowed) await Promise.all([refreshAll(), loadActivity()]);
      } catch (error) {
        console.error("ADMIN LOAD ERROR (session):", error);
        setActionMessage("Impossible de charger le centre de pilotage. Actualisez la page.");
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshAll, loadActivity]);

  // Temps réel : chaque nouvel événement du journal s'affiche tout de suite, et les chiffres
  // et graphiques se rechargent (regroupés : une seule actualisation pour une rafale d'événements).
  useEffect(() => {
    if (!hasAdminAccess || activityUnavailable) {
      if (activityUnavailable) setLiveStatus("polling");
      return;
    }
    const unsubscribe = subscribeToActivity(
      (event) => {
        setEvents((current) => mergeActivity(current, event));
        if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(() => void refreshAll(true), 1500);
      },
      setLiveStatus,
    );
    return () => {
      unsubscribe();
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [hasAdminAccess, activityUnavailable, refreshAll]);

  // Actualisation automatique (seulement quand l'onglet du navigateur est visible).
  useEffect(() => {
    if (!hasAdminAccess) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshAll(true);
      if (liveStatus !== "live") void loadActivity();
    }, liveStatus === "live" ? SAFETY_POLL_MS : POLL_MS);
    return () => window.clearInterval(id);
  }, [hasAdminAccess, liveStatus, refreshAll, loadActivity]);

  async function decideStand(id: string, status: "approved" | "rejected") { setActionMessage(null); if (!await updateStandStatus(id, status)) { setActionMessage("Impossible de mettre à jour ce stand."); return; } await refreshAll(); }
  async function removeStandForAdmin(stand: Stand) { if (!window.confirm(`Supprimer définitivement le stand « ${stand.name} » ?`)) return; setActionMessage(null); const result = await deleteStandForAdmin(String(stand.id)); if (result.error) { setActionMessage(result.error); return; } await refreshAll(); }
  async function decideVerification(id: string, status: "approved" | "rejected", note?: string) { setActionMessage(null); if (!await setVerificationStatus(id, status, note)) { setActionMessage("Impossible de mettre à jour cette vérification."); return; } await refreshAll(); }
  async function viewCard(path: string) { const popup = window.open("about:blank", "_blank"); const result = await getStudentIdSignedUrl(path); if (result.url) { if (popup) popup.location.href = result.url; else window.open(result.url, "_blank", "noopener,noreferrer"); } else { popup?.close(); setActionMessage(result.error || "Impossible d'ouvrir la carte."); } }
  async function decideReview(id: string, status: "approved" | "rejected") { if (!await updateReviewStatus(id, status)) { setActionMessage("Impossible de mettre à jour cet avis."); return; } setReviews((items) => items.map((item) => item.id === id ? { ...item, status } : item)); setReviewStats(await getReviewStats()); }
  async function removeReview(id: string) { if (!window.confirm("Supprimer définitivement cet avis ?")) return; if (!await deleteReviewForAdmin(id)) { setActionMessage("Impossible de supprimer cet avis."); return; } setReviews((items) => items.filter((item) => item.id !== id)); setReviewStats(await getReviewStats()); }
  async function toggleSuspension(user: ManagedUser) {
    const suspend = user.is_active !== false;
    const name = user.full_name || "ce compte";
    const warning = suspend ? "\n\nLe compte pourra toujours se connecter et naviguer, mais ne pourra plus publier de nouveaux produits ni de nouveaux stands." : "";
    if (!window.confirm(`${suspend ? "Suspendre" : "Réactiver"} le compte de ${name} ?${warning}`)) return;
    setActionMessage(null);
    const result = await setUserSuspension(user.id, suspend);
    if (!result.ok) { setActionMessage(result.message || "Impossible de modifier la suspension."); return; }
    setUsers((items) => items.map((item) => (item.id === user.id ? { ...item, is_active: !suspend } : item)));
    setActionMessage(`Le compte de ${name} a été ${suspend ? "suspendu" : "réactivé"}.`);
  }
  function removeUser(user: ManagedUser) { setActionMessage(null); setAccountPendingDeletion(user); }
  async function onSubscriptionGranted(message: string) { await refreshAll(); setActionMessage(message); }
  async function confirmUserDeletion() { if (!accountPendingDeletion) return; setActionMessage(null); setDeletingUserId(accountPendingDeletion.id); const result = await deleteUserAccount(accountPendingDeletion.id); setDeletingUserId(null); if (!result.ok) { setActionMessage(result.message || "Impossible de supprimer ce compte."); return; } const deletedName = accountPendingDeletion.full_name || "ce compte"; setUsers((items) => items.filter((item) => item.id !== accountPendingDeletion.id)); setStats((current) => current ? { ...current, totalUsers: Math.max(current.totalUsers - 1, 0) } : current); setAccountPendingDeletion(null); setActionMessage(`Le compte de ${deletedName} a été supprimé.`); }

  function openUsers(filter: UserFilter) {
    setUsersFilter(filter);
    setTab("users");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openTab(next: Tab) {
    setTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const pendingStands = useMemo(() => stands.filter((stand) => stand.status === "pending"), [stands]);
  const kpis = useMemo(() => {
    const now = Date.now();
    const signupWindows = countInWindows(users.map((user) => user.created_at), 7, now);
    const paidEvents = events.filter((event) => event.action === "paiement_reussi");
    const paid30 = paidEvents.filter((event) => now - new Date(event.created_at).getTime() < 30 * 86_400_000);
    const paidPrev = paidEvents.filter((event) => {
      const age = now - new Date(event.created_at).getTime();
      return age >= 30 * 86_400_000 && age < 60 * 86_400_000;
    });
    const sum = (list: ActivityEvent[]) => list.reduce((total, event) => total + (Number(event.details?.amount) || 0), 0);
    return {
      signups7: signupWindows.current,
      signupDelta: percentChange(signupWindows.current, signupWindows.previous),
      collected: totalCollected(users),
      collected30: sum(paid30),
      collectedDelta: paidEvents.length ? percentChange(sum(paid30), sum(paidPrev)) : null,
      expiringSoon: users.filter((user) => expiresWithin(user, 7)).length,
      abandoned: users.filter((user) => user.abandoned_payment_at).length,
      tierCounts: TIER_TILES.map((tile) => ({ ...tile, count: users.filter((user) => user.subscription_tier === tile.tier && isActiveVendor(user, now)).length })),
      activeVendors: users.filter((user) => isActiveVendor(user, now)).length,
    };
  }, [users, events]);

  if (loading) return <PageShell><AdminSkeleton /></PageShell>;
  if (!me || !hasAdminAccess) return <PageShell><main className="container-ucao py-24 text-center"><p className="text-xl font-medium">Accès réservé aux administrateurs.</p></main></PageShell>;

  const firstName = me.full_name.split(" ")[0] || "";
  const toHandle = verifications.length + pendingStands.length + reviewStats.pending;
  const isOwnerPhoto = me.email === OWNER_PHOTO_EMAIL;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "dashboard", label: "Tableau de bord" },
    { key: "users", label: "Utilisateurs", count: kpis.abandoned },
    { key: "moderation", label: "Modération", count: toHandle },
    { key: "clubs", label: me.role === "ADMIN" ? "Clubs & équipe" : "Clubs" },
    { key: "history", label: "Historique" },
  ];
  const quickActions: { title: string; hint: string; Icon: typeof Shield; count?: number; onClick?: () => void; href?: string; external?: boolean }[] = [
    { title: "Cartes à vérifier", hint: "Cartes d'étudiant et professions", Icon: IdCard, count: verifications.length, onClick: () => openTab("moderation") },
    { title: "Stands à valider", hint: "Nouveaux stands en attente", Icon: Store, count: pendingStands.length, onClick: () => openTab("moderation") },
    { title: "Avis à modérer", hint: "Avis laissés sur la plateforme", Icon: MessageSquareQuote, count: reviewStats.pending, onClick: () => openTab("moderation") },
    { title: "Paiements abandonnés", hint: "À relancer sur WhatsApp", Icon: HandCoins, count: kpis.abandoned, onClick: () => openUsers("abandon") },
    { title: "Expirent sous 7 jours", hint: "Vendeurs à prévenir", Icon: Clock3, count: kpis.expiringSoon, onClick: () => openUsers("expirent") },
    { title: "Voir le site", hint: "Nouvel onglet", Icon: Globe2, href: "/", external: true },
  ];
  const contentRows: { label: string; value: number; Icon: typeof Shield; onClick: () => void }[] = [
    { label: "Utilisateurs", value: stats?.totalUsers ?? users.length, Icon: Users, onClick: () => openUsers("tous") },
    { label: "Vendeurs actifs", value: kpis.activeVendors, Icon: Crown, onClick: () => openUsers("vendeurs") },
    { label: "Produits publiés", value: stats?.totalProducts ?? 0, Icon: Package, onClick: () => openTab("history") },
    { label: "Stands", value: stands.length, Icon: Store, onClick: () => openTab("moderation") },
    { label: "Avis", value: reviewStats.total, Icon: MessageSquareQuote, onClick: () => openTab("moderation") },
  ];

  return <PageShell>
    <main className={cn("admin-pilotage min-h-screen pb-20", ADMIN_PAGE_BG)}>
      <div className="container-ucao pt-6 sm:pt-8">
        {/* Barre du centre de pilotage */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-[14px] bg-ucao-red text-sm font-bold text-white shadow-sm">U</span>
            <div className="leading-tight">
              <p className="font-semibold">UCAO Marketplace</p>
              <p className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Centre de pilotage</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LiveDot status={liveStatus} />
            <a className={ICON_BUTTON} href="/" target="_blank" rel="noopener noreferrer" aria-label="Voir le site (nouvel onglet)" title="Voir le site"><Globe2 size={18} /></a>
            <button className={cn(ICON_BUTTON, "relative")} type="button" onClick={() => openTab("moderation")} aria-label={`${toHandle} élément(s) à traiter`} title="À traiter">
              <ShieldAlert size={18} />
              {toHandle > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-ucao-red px-1 text-[11px] font-bold text-white">{toHandle}</span>}
            </button>
            <button className={ICON_BUTTON} type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre"} title={theme === "dark" ? "Mode clair" : "Mode sombre"}>
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {isOwnerPhoto ? (
              <Image src="/images/alfred.jpg" alt="Alfred AYITOU" width={48} height={48} className="size-12 rounded-full border-2 border-white object-cover shadow-md dark:border-[#0f2036]" />
            ) : (
              <Avatar name={me.full_name} className="size-12 border-2 border-white bg-ucao-navy text-white shadow-md dark:border-[#0f2036]" />
            )}
          </div>
        </header>

        <nav className="mt-5"><PillTabs items={tabs} value={tab} onChange={openTab} label="Sections du centre de pilotage" /></nav>

        {actionMessage && <p className={`notice mt-5 ${SUCCESS_PREFIXES.some((prefix) => actionMessage.startsWith(prefix)) ? "" : "notice-error"}`} role="status">{actionMessage}</p>}

        {tab === "dashboard" && (
          <div className="mt-8 space-y-5">
            {/* Accueil, photo de la plateforme et carte de profil */}
            <section className="grid gap-5 lg:grid-cols-[1.15fr_1fr] xl:grid-cols-[1.15fr_1fr_0.72fr]">
              <div className="flex flex-col justify-between gap-8 py-2">
                <div>
                  <p className="text-sm text-ucao-muted dark:text-[#a8b8cc]">{todayLabel()}</p>
                  <h1 className="mt-3 text-[clamp(36px,5vw,56px)] font-semibold leading-[1.05] tracking-tight">
                    Bienvenue <span className="text-ucao-red dark:text-[#ff9aa0]">{firstName}</span>
                  </h1>
                  <p className="mt-4 max-w-md text-[15px] text-ucao-muted dark:text-[#a8b8cc]">
                    {toHandle > 0
                      ? `${toHandle} élément${toHandle > 1 ? "s attendent" : " attend"} votre réponse. Tout le reste est à jour.`
                      : "Rien à traiter pour le moment : tout est à jour."}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button type="button" className={PILL_PRIMARY} onClick={() => openTab(toHandle > 0 ? "moderation" : "users")}>
                      {toHandle > 0 ? <><Check size={16} /> Traiter maintenant</> : <><Users size={16} /> Voir les utilisateurs</>}
                    </button>
                    <button type="button" className={PILL_GHOST} onClick={() => openTab("history")}>Voir l&apos;historique <ArrowRight size={16} /></button>
                  </div>
                </div>
                <dl className="grid grid-cols-3 divide-x divide-black/[0.08] dark:divide-white/10">
                  <div className="pr-4">
                    <dt className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Inscriptions (7 j)</dt>
                    <dd className="mt-2 text-3xl font-semibold">{kpis.signups7}</dd>
                    <Delta value={kpis.signupDelta} hint="vs 7 j précédents" />
                  </div>
                  <div className="px-4">
                    <dt className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Vendeurs actifs</dt>
                    <dd className="mt-2 text-3xl font-semibold">{kpis.activeVendors}</dd>
                    <p className="mt-1 text-xs text-ucao-muted dark:text-[#a8b8cc]">{kpis.expiringSoon} expire{kpis.expiringSoon > 1 ? "nt" : ""} sous 7 j</p>
                  </div>
                  <div className="pl-4">
                    <dt className="flex items-center gap-1.5 text-xs text-ucao-muted dark:text-[#a8b8cc]">
                      Encaissé
                      <button
                        type="button"
                        onClick={toggleHideAmounts}
                        className="grid size-6 place-items-center rounded-full text-ucao-muted transition hover:bg-[#ece4d8] hover:text-ucao-ink dark:hover:bg-white/10 dark:hover:text-white"
                        aria-pressed={hideAmounts}
                        aria-label={hideAmounts ? "Afficher le montant encaissé" : "Masquer le montant encaissé"}
                        title={hideAmounts ? "Afficher le montant" : "Masquer le montant"}
                      >
                        {hideAmounts ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </dt>
                    <dd className="mt-2 text-3xl font-semibold">
                      {hideAmounts ? <span aria-label="Montant masqué">{MASKED_AMOUNT}</span> : kpis.collected.toLocaleString("fr-FR")}
                      <span className="ml-1 text-sm font-medium text-ucao-muted">FCFA</span>
                    </dd>
                    {kpis.collectedDelta !== null ? <Delta value={kpis.collectedDelta} hint={`${hideAmounts ? `${MASKED_AMOUNT} FCFA` : formatFcfa(kpis.collected30)} sur 30 j`} /> : <p className="mt-1 text-xs text-ucao-muted dark:text-[#a8b8cc]">depuis le lancement</p>}
                  </div>
                </dl>
              </div>

              <div className="relative isolate min-h-[320px] overflow-hidden rounded-[28px] shadow-[0_18px_40px_-28px_rgba(30,42,110,0.6)]">
                <Image src="/images/admin-hero.jpg" alt="" fill sizes="(min-width: 1280px) 34vw, (min-width: 1024px) 45vw, 100vw" className="-z-20 object-cover" priority />
                <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(7,20,38,0.05)_35%,rgba(7,20,38,0.78)_100%)]" />
                <div className="absolute left-5 top-5"><LiveDot status={liveStatus} /></div>
                <div className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-4 text-white">
                  <div>
                    <p className="text-xs text-white/75">Plateforme en direct</p>
                    <p className="mt-1 text-2xl font-semibold">{events.filter((event) => Date.now() - new Date(event.created_at).getTime() < 86_400_000).length} événement(s) en 24 h</p>
                    {lastSync && <p className="mt-1 text-xs text-white/70">Mis à jour à {lastSync.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</p>}
                  </div>
                  <button type="button" onClick={() => openTab("history")} className="grid size-12 shrink-0 place-items-center rounded-full bg-white text-ucao-ink shadow-lg transition hover:scale-105" aria-label="Ouvrir l'historique"><ArrowUpRight size={18} /></button>
                </div>
              </div>

              <div className={cn(CARD, "flex flex-col items-center p-6 text-center lg:col-span-2 xl:col-span-1")}>
                {isOwnerPhoto ? (
                  <Image src="/images/alfred.jpg" alt="Alfred AYITOU" width={128} height={128} className="size-28 rounded-[28px] object-cover" />
                ) : (
                  <Avatar name={me.full_name} className="size-28 rounded-[28px] bg-ucao-navy text-3xl text-white" />
                )}
                <p className="mt-4 text-lg font-semibold">{me.full_name}</p>
                <p className="text-sm text-ucao-muted dark:text-[#a8b8cc]">{me.role === "ADMIN" ? "Propriétaire du site" : "Administrateur"}</p>
                <div className="mt-4 flex gap-2">
                  <a className={ICON_BUTTON} href="/" target="_blank" rel="noopener noreferrer" aria-label="Voir le site" title="Voir le site"><ExternalLink size={17} /></a>
                  <Link className={ICON_BUTTON} href="/espace-clubs" aria-label="Espace clubs" title="Espace clubs"><UsersRound size={17} /></Link>
                  <Link className={ICON_BUTTON} href="/profil" aria-label="Mon profil" title="Mon profil"><UserRound size={17} /></Link>
                </div>
                <Link className={cn(PILL_PRIMARY, "mt-5 w-full")} href="/profil">Modifier mon profil</Link>
              </div>
            </section>

            {/* Raccourcis */}
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Raccourcis">
              {quickActions.map((action) => {
                const content = (
                  <>
                    <span className={cn("grid size-11 shrink-0 place-items-center rounded-full", SOFT)}><action.Icon size={18} /></span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-sm font-semibold">{action.title}</span>
                      <span className="block truncate text-xs text-ucao-muted dark:text-[#a8b8cc]">{action.hint}</span>
                    </span>
                    {action.count !== undefined && (
                      <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", action.count > 0 ? "bg-ucao-red text-white" : "bg-[#f1ece4] text-ucao-muted dark:bg-white/10")}>{action.count}</span>
                    )}
                  </>
                );
                const className = cn(CARD, "flex items-center gap-3 p-4 transition hover:-translate-y-0.5 hover:shadow-[0_24px_48px_-28px_rgba(30,42,110,0.5)]");
                return action.href ? (
                  <a key={action.title} className={className} href={action.href} target={action.external ? "_blank" : undefined} rel={action.external ? "noopener noreferrer" : undefined}>{content}</a>
                ) : (
                  <button key={action.title} type="button" className={className} onClick={action.onClick}>{content}</button>
                );
              })}
            </section>

            {/* Activité en direct, paliers, contenus */}
            <section className="grid gap-5 lg:grid-cols-3">
              <div className={cn(CARD, "p-6")}>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold">Activité en direct</h2>
                  <button type="button" className={cn(ICON_BUTTON, "size-10")} onClick={() => openTab("history")} aria-label="Ouvrir l'historique"><ArrowUpRight size={16} /></button>
                </div>
                <LiveActivityChart events={events} unavailable={activityUnavailable} />
              </div>

              <div className={cn(CARD, "flex flex-col p-6")}>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold">Paliers actifs</h2>
                  <button type="button" className={cn(ICON_BUTTON, "size-10")} onClick={() => openUsers("vendeurs")} aria-label="Voir les vendeurs actifs"><ArrowUpRight size={16} /></button>
                </div>
                <p className="mt-4 text-4xl font-semibold tracking-tight">{kpis.activeVendors}<span className="ml-2 text-sm font-normal text-ucao-muted dark:text-[#a8b8cc]">vendeurs en ligne</span></p>
                <div className="mt-5 grid grid-cols-3 gap-2.5">
                  {kpis.tierCounts.map((tile, index) => (
                    <div key={tile.tier} className={cn("rounded-[20px] p-4", index === 2 ? "bg-ucao-navy text-white dark:bg-white dark:text-ucao-navy" : SOFT)}>
                      <p className="text-sm font-semibold">{tile.label}</p>
                      <div className="mt-3 flex gap-1" aria-hidden="true">
                        {Array.from({ length: 4 }, (_, dot) => (
                          <span key={dot} className={cn("size-1.5 rounded-full", dot < Math.min(tile.count, 4) ? (index === 2 ? "bg-current" : "bg-ucao-red") : "bg-current opacity-20")} />
                        ))}
                      </div>
                      <p className={cn("mt-3 text-xs", index === 2 ? "opacity-75" : "text-ucao-muted dark:text-[#a8b8cc]")}>{tile.count} actif{tile.count > 1 ? "s" : ""}</p>
                    </div>
                  ))}
                </div>
                <button type="button" className="mt-auto inline-flex items-center gap-2 pt-6 text-sm font-semibold hover:text-ucao-red" onClick={() => openUsers("expirent")}>
                  {kpis.expiringSoon} abonnement{kpis.expiringSoon > 1 ? "s expirent" : " expire"} sous 7 jours <ArrowRight size={15} />
                </button>
              </div>

              <div className={cn(CARD, "p-6")}>
                <h2 className="text-base font-semibold">Contenus de la plateforme</h2>
                <ul className="mt-4 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {contentRows.map((row) => (
                    <li key={row.label}>
                      <button type="button" onClick={row.onClick} className="flex w-full items-center gap-3 py-3 text-left transition hover:text-ucao-red">
                        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", SOFT)}><row.Icon size={16} /></span>
                        <span className="flex-1 text-sm">{row.label}</span>
                        <span className="text-sm font-semibold">{row.value.toLocaleString("fr-FR")}</span>
                        <ArrowRight size={15} className="text-ucao-muted" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <ActivityInbox events={events} unavailable={activityUnavailable} onOpenHistory={() => openTab("history")} />

            <section>
              <h2 className="mb-4 mt-10 text-xl font-semibold">Statistiques détaillées</h2>
              {stats && <AdminCharts stats={stats} signups={signups} productPublishes={productPublishes} userSignups={userSignups} roles={roles} tiers={tiers} />}
            </section>
          </div>
        )}

        {tab === "users" && (
          <div className="mt-8">
            <AdminUsersTable key={usersFilter} initialFilter={usersFilter} users={users} duplicateFlags={duplicateFlags} meId={me.id} onToggleSuspension={toggleSuspension} onDelete={removeUser} onGranted={onSubscriptionGranted} />
          </div>
        )}

        {tab === "moderation" && (
          <div className="mt-8 space-y-5">
            <section className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
              <AdminVerifications verifications={verifications} flags={duplicateFlags} onViewCard={viewCard} onDecide={decideVerification} />
              <article className={cn(CARD, "p-5 sm:p-7")}>
                <div className="mb-5 flex items-center justify-between"><div><h2 className="text-xl font-semibold">Stands à traiter</h2><p className="mt-1 text-sm text-ucao-muted">À valider avant d&apos;apparaître dans le catalogue</p></div><span className="text-3xl font-semibold text-ucao-red dark:text-[#ff9aa0]">{pendingStands.length}</span></div>
                {pendingStands.length ? <ul className="space-y-2.5">{pendingStands.map((stand) => <li key={stand.id} className={cn("flex items-center justify-between gap-3 rounded-[20px] p-3.5", SOFT)}><div className="min-w-0"><p className="truncate font-medium">{stand.name}</p><p className="text-xs text-ucao-muted">{stand.seller?.name}</p></div><div className="flex gap-1.5"><button className="grid size-10 place-items-center rounded-full bg-ucao-navy text-white transition hover:bg-ucao-navy/90 dark:bg-white dark:text-ucao-navy" type="button" onClick={() => decideStand(String(stand.id), "approved")} aria-label="Valider" title="Valider"><Check size={15} /></button><button className={cn(ICON_BUTTON, "size-10")} type="button" onClick={() => decideStand(String(stand.id), "rejected")} aria-label="Rejeter" title="Rejeter"><X size={15} /></button><button className={cn(ICON_BUTTON, "size-10 text-ucao-red")} type="button" onClick={() => removeStandForAdmin(stand)} aria-label={`Supprimer le stand ${stand.name}`} title="Supprimer définitivement"><Trash2 size={15} /></button></div></li>)}</ul> : <p className="rounded-[20px] bg-ucao-success-soft p-5 font-medium text-ucao-success dark:bg-[#12352a]">Aucun stand à traiter.</p>}
              </article>
            </section>
            <article className={cn(CARD, "p-5 sm:p-7")}>
              <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold">Gestion des stands</h2><span className="text-sm font-medium text-ucao-muted">{stands.length} stand{stands.length > 1 ? "s" : ""}</span></div>
              {stands.length ? <ul className="max-h-96 space-y-2 overflow-auto pr-1">{stands.map((stand) => <li key={stand.id} className={cn("flex items-center justify-between gap-3 rounded-[20px] p-3.5", SOFT)}><div className="min-w-0"><p className="truncate font-medium">{stand.name}</p><p className="text-xs text-ucao-muted">{stand.seller?.name || "Vendeur UCAO"} · {stand.status === "approved" ? "Validé" : stand.status === "rejected" ? "Rejeté" : "En attente"}</p></div><button className={cn(PILL_GHOST, "min-h-9 px-3.5 text-xs text-ucao-red")} type="button" onClick={() => removeStandForAdmin(stand)}><Trash2 size={14} /> Supprimer</button></li>)}</ul> : <p className={cn("rounded-[20px] p-5 text-sm text-ucao-muted", SOFT)}>Aucun stand enregistré.</p>}
            </article>
            <article className={cn(CARD, "p-5 sm:p-7")}>
              <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold">Avis</h2><span className="text-sm font-medium text-ucao-muted">{reviewStats.pending} en attente</span></div>
              {reviews.length ? <ul className="grid gap-3 md:grid-cols-2">{reviews.slice(0, 12).map((review) => <li key={review.id} className={cn("rounded-[20px] p-4", SOFT)}><div className="flex items-start justify-between gap-3"><div><Stars rating={review.rating} /><p className="mt-2 line-clamp-3 text-sm text-ucao-muted">«{review.comment}»</p>{review.author?.name && <p className="mt-2 text-xs font-medium">{review.author.name}</p>}</div><button className={cn(ICON_BUTTON, "size-9 shrink-0 text-ucao-red")} type="button" onClick={() => removeReview(review.id)} aria-label="Supprimer l'avis"><Trash2 size={15} /></button></div>{review.status === "pending" && <div className="mt-3 flex gap-2"><button className={cn(PILL_PRIMARY, "min-h-9 px-3.5 text-xs")} type="button" onClick={() => decideReview(review.id, "approved")}><Check size={14} /> Valider</button><button className={cn(PILL_GHOST, "min-h-9 px-3.5 text-xs")} type="button" onClick={() => decideReview(review.id, "rejected")}><X size={14} /> Rejeter</button></div>}</li>)}</ul> : <p className={cn("rounded-[20px] p-5 font-medium text-ucao-muted", SOFT)}>Aucun avis enregistré.</p>}
            </article>
          </div>
        )}

        {tab === "history" && (
          <div className="mt-8">
            <ActivityHistory events={events} unavailable={activityUnavailable} error={activityError} hasMore={hasMoreHistory} loadingMore={loadingMoreHistory} onLoadMore={loadMoreHistory} />
          </div>
        )}
      </div>

      {/* Ces composants posent eux-mêmes leur conteneur : ils restent hors du conteneur principal. */}
      {tab === "clubs" && (
        <div className="mt-3">
          {me.role === "ADMIN" && <AdminTeam />}
          <AdminClubs />
        </div>
      )}

      {accountPendingDeletion && <div className="fixed inset-0 z-50 grid place-items-center bg-[#071426]/65 p-4" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
        <div className={cn(CARD, "w-full max-w-md p-6 shadow-2xl")}>
          <p className="text-xs font-semibold uppercase tracking-wide text-ucao-red">Action irréversible</p>
          <h2 id="delete-account-title" className="mt-1 text-2xl font-semibold">Supprimer ce compte ?</h2>
          <p className="mt-3 text-sm text-ucao-muted">Le compte de <strong>{accountPendingDeletion.full_name || "cet utilisateur"}</strong> et ses données associées seront définitivement supprimés.</p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button className={PILL_GHOST} type="button" onClick={() => setAccountPendingDeletion(null)} disabled={Boolean(deletingUserId)}>Annuler</button>
            <button className="inline-flex min-h-11 items-center justify-center rounded-full bg-ucao-red px-5 text-sm font-semibold text-white hover:bg-ucao-red/90 disabled:opacity-60" type="button" onClick={confirmUserDeletion} disabled={Boolean(deletingUserId)}>{deletingUserId ? "Suppression..." : "Supprimer définitivement"}</button>
          </div>
        </div>
      </div>}
    </main>
  </PageShell>;
}
