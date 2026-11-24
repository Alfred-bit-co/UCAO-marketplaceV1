import { createClient, isSupabaseConfigured } from "./supabase";

/**
 * Journal d'activité du centre de pilotage (table public.activity_log).
 * Lecture seule côté site : seuls les déclencheurs de la base écrivent dans le journal,
 * et la RLS réserve la lecture aux administrateurs.
 */

export type ActivityCategory = "compte" | "abonnement" | "paiement" | "moderation" | "catalogue" | "admin";

export type ActivityEvent = {
  id: number;
  created_at: string;
  category: ActivityCategory;
  action: string;
  summary: string;
  actor_id: string | null;
  actor_name: string | null;
  target_id: string | null;
  target_name: string | null;
  details: Record<string, unknown>;
};

export const ACTIVITY_CATEGORIES: { key: ActivityCategory | "tous"; label: string }[] = [
  { key: "tous", label: "Tout" },
  { key: "compte", label: "Comptes" },
  { key: "abonnement", label: "Abonnements" },
  { key: "paiement", label: "Paiements" },
  { key: "moderation", label: "Modération" },
  { key: "catalogue", label: "Catalogue" },
  { key: "admin", label: "Actions admin" },
];

export const CATEGORY_LABEL: Record<ActivityCategory, string> = {
  compte: "Compte",
  abonnement: "Abonnement",
  paiement: "Paiement",
  moderation: "Modération",
  catalogue: "Catalogue",
  admin: "Action admin",
};

/** Libellés lisibles des clés de details (le reste est affiché tel quel). */
const DETAIL_LABELS: Record<string, string> = {
  email: "E-mail",
  type: "Type de compte",
  role: "Rôle",
  tier: "Palier",
  amount: "Montant (FCFA)",
  status: "Statut",
  days: "Durée (jours)",
  note: "Note",
  previous_tier: "Palier précédent",
  new_expires_at: "Nouvelle expiration",
  expires_at: "Expiration",
  ends_at: "Fin",
  name: "Nom",
  price: "Prix (FCFA)",
  rating: "Note (/5)",
  extrait: "Extrait",
  transaction: "Transaction FedaPay",
};

const HIDDEN_DETAIL_KEYS = new Set(["backfill", "payment_id", "product_id", "stand_id", "review_id"]);

const DAY_MS = 24 * 60 * 60 * 1000;

export type ActivityLoadResult = { events: ActivityEvent[]; unavailable: boolean; error: string | null };

/** Derniers événements (du plus récent au plus ancien). unavailable = table pas encore créée (SQL à lancer). */
export async function getActivityLog(options: { limit?: number; before?: string | null; category?: ActivityCategory | "tous" } = {}): Promise<ActivityLoadResult> {
  if (!isSupabaseConfigured()) return { events: [], unavailable: true, error: null };
  const supabase = createClient();
  if (!supabase) return { events: [], unavailable: true, error: null };

  let query = supabase
    .from("activity_log")
    .select("id, created_at, category, action, summary, actor_id, actor_name, target_id, target_name, details")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(options.limit ?? 100);
  if (options.before) query = query.lt("created_at", options.before);
  if (options.category && options.category !== "tous") query = query.eq("category", options.category);

  const { data, error } = await query;
  if (error) {
    // Table absente (le SQL n'a pas encore été lancé) : ce n'est pas une panne.
    if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST116") {
      return { events: [], unavailable: true, error: null };
    }
    console.error("SUPABASE ERROR (getActivityLog):", error);
    return { events: [], unavailable: false, error: "Impossible de charger l'historique pour le moment." };
  }
  return { events: (data as ActivityEvent[] | null) ?? [], unavailable: false, error: null };
}

export type LiveStatus = "connecting" | "live" | "polling";

/**
 * Temps réel : appelle onInsert à chaque nouvel événement du journal.
 * Renvoie une fonction de nettoyage. Si le temps réel n'est pas disponible, onStatus("polling")
 * est appelé et la page se rabat sur une actualisation automatique.
 */
export function subscribeToActivity(onInsert: (event: ActivityEvent) => void, onStatus: (status: LiveStatus) => void): () => void {
  const supabase = createClient();
  if (!supabase) {
    onStatus("polling");
    return () => undefined;
  }
  onStatus("connecting");
  const channel = supabase
    .channel("admin-activity-log")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_log" }, (payload) => {
      onInsert(payload.new as ActivityEvent);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") onStatus("live");
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") onStatus("polling");
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}

// ===== Fonctions pures (testées) =====

export function filterActivity(events: ActivityEvent[], category: ActivityCategory | "tous", search: string): ActivityEvent[] {
  const query = search.trim().toLowerCase();
  return events.filter((event) => {
    if (category !== "tous" && event.category !== category) return false;
    if (!query) return true;
    return [event.summary, event.actor_name, event.target_name, event.action]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });
}

/** Ajoute un événement en tête sans doublon (le temps réel peut renvoyer une ligne déjà chargée). */
export function mergeActivity(events: ActivityEvent[], incoming: ActivityEvent, max = 500): ActivityEvent[] {
  if (events.some((event) => event.id === incoming.id)) return events;
  return [incoming, ...events].slice(0, max);
}

/** Nombre d'événements par jour sur les `days` derniers jours (le dernier point = aujourd'hui). */
export function activityPerDay(
  events: Pick<ActivityEvent, "created_at" | "category">[],
  days = 14,
  now: number = Date.now(),
  category?: ActivityCategory,
): { day: string; date: string; count: number }[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = today.getTime() - (days - 1) * DAY_MS;
  const buckets = Array.from({ length: days }, (_, index) => {
    const date = new Date(start + index * DAY_MS);
    return {
      day: date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
      date: date.toISOString().slice(0, 10),
      count: 0,
    };
  });
  for (const event of events) {
    if (category && event.category !== category) continue;
    const time = new Date(event.created_at).getTime();
    if (Number.isNaN(time) || time < start) continue;
    const index = Math.floor((time - start) / DAY_MS);
    if (index >= 0 && index < days) buckets[index].count += 1;
  }
  return buckets;
}

/** Variation en % entre deux périodes (null si la période précédente est vide). */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Compte des dates dans les `days` derniers jours et dans la période précédente de même longueur. */
export function countInWindows(dates: (string | null | undefined)[], days: number, now: number = Date.now()): { current: number; previous: number } {
  const span = days * DAY_MS;
  let current = 0;
  let previous = 0;
  for (const value of dates) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) continue;
    const age = now - time;
    if (age >= 0 && age < span) current += 1;
    else if (age >= span && age < 2 * span) previous += 1;
  }
  return { current, previous };
}

/** « à l'instant », « il y a 5 min », « il y a 3 h », « il y a 2 j », puis la date. */
export function timeAgo(date: string, now: number = Date.now()): string {
  const time = new Date(date).getTime();
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 45) return "à l'instant";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const daysAgo = Math.round(hours / 24);
  if (daysAgo < 7) return `il y a ${daysAgo} j`;
  return new Date(time).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

/** Détails affichables (clés techniques masquées, libellés en français). */
export function readableDetails(details: Record<string, unknown> | null | undefined): { label: string; value: string }[] {
  if (!details) return [];
  return Object.entries(details)
    .filter(([key, value]) => !HIDDEN_DETAIL_KEYS.has(key) && value !== null && value !== undefined && value !== "")
    .map(([key, value]) => {
      let text = typeof value === "object" ? JSON.stringify(value) : String(value);
      if (/_at$/.test(key) && !Number.isNaN(Date.parse(text))) {
        text = new Date(text).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
      }
      return { label: DETAIL_LABELS[key] ?? key, value: text };
    });
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  // Neutralise les formules (=, +, -, @) quand le fichier est ouvert dans un tableur.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Export CSV de l'historique (séparateur « ; » pour Excel en français). */
export function activityToCsv(events: ActivityEvent[]): string {
  const header = ["Date", "Catégorie", "Action", "Résumé", "Auteur", "Concerné", "Détails"];
  const rows = events.map((event) => [
    new Date(event.created_at).toLocaleString("fr-FR"),
    CATEGORY_LABEL[event.category] ?? event.category,
    event.action,
    event.summary,
    event.actor_name ?? "",
    event.target_name ?? "",
    event.details ?? {},
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
}
