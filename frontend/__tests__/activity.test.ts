import { describe, expect, it } from "vitest";
import {
  activityPerDay,
  activityToCsv,
  countInWindows,
  filterActivity,
  mergeActivity,
  percentChange,
  readableDetails,
  timeAgo,
  type ActivityEvent,
} from "@/lib/activity";

const NOW = Date.parse("2026-11-24T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function event(overrides: Partial<ActivityEvent> = {}): ActivityEvent {
  return {
    id: 1,
    created_at: new Date(NOW - HOUR).toISOString(),
    category: "compte",
    action: "inscription",
    summary: "Nouvelle inscription : Koffi Mensah",
    actor_id: null,
    actor_name: "Koffi Mensah",
    target_id: null,
    target_name: "Koffi Mensah",
    details: {},
    ...overrides,
  };
}

describe("journal d'activité", () => {
  it("filtre par catégorie et par recherche", () => {
    const events = [event({ id: 1 }), event({ id: 2, category: "paiement", summary: "Paiement réussi : Ama · PREMIUM · 1500 FCFA", actor_name: "Système", target_name: "Ama" })];
    expect(filterActivity(events, "paiement", "").map((item) => item.id)).toEqual([2]);
    expect(filterActivity(events, "tous", "koffi").map((item) => item.id)).toEqual([1]);
    expect(filterActivity(events, "tous", "").length).toBe(2);
  });

  it("ajoute un événement temps réel en tête, sans doublon", () => {
    const events = [event({ id: 1 })];
    expect(mergeActivity(events, event({ id: 2 })).map((item) => item.id)).toEqual([2, 1]);
    expect(mergeActivity(events, event({ id: 1 }))).toBe(events);
  });

  it("compte les événements par jour sur 14 jours", () => {
    const events = [event({ created_at: new Date(NOW).toISOString() }), event({ created_at: new Date(NOW - 2 * DAY).toISOString() }), event({ created_at: new Date(NOW - 30 * DAY).toISOString() })];
    const days = activityPerDay(events, 14, NOW);
    expect(days).toHaveLength(14);
    expect(days.reduce((sum, day) => sum + day.count, 0)).toBe(2);
    expect(days[13].count).toBe(1);
  });

  it("calcule les variations entre deux périodes", () => {
    const dates = [NOW - DAY, NOW - 2 * DAY, NOW - 8 * DAY].map((time) => new Date(time).toISOString());
    expect(countInWindows(dates, 7, NOW)).toEqual({ current: 2, previous: 1 });
    expect(percentChange(2, 1)).toBe(100);
    expect(percentChange(1, 2)).toBe(-50);
    expect(percentChange(0, 0)).toBeNull();
  });

  it("écrit des durées lisibles", () => {
    expect(timeAgo(new Date(NOW - 10_000).toISOString(), NOW)).toBe("à l'instant");
    expect(timeAgo(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toBe("il y a 5 min");
    expect(timeAgo(new Date(NOW - 3 * HOUR).toISOString(), NOW)).toBe("il y a 3 h");
    expect(timeAgo(new Date(NOW - 2 * DAY).toISOString(), NOW)).toBe("il y a 2 j");
  });

  it("masque les clés techniques et traduit les autres", () => {
    const details = readableDetails({ backfill: true, payment_id: "x", tier: "PREMIUM", amount: 1500 });
    expect(details).toEqual([
      { label: "Palier", value: "PREMIUM" },
      { label: "Montant (FCFA)", value: "1500" },
    ]);
  });

  it("exporte en CSV sans formule exécutable", () => {
    const csv = activityToCsv([event({ summary: "=HYPERLINK(\"http://x\")" })]);
    const [header, row] = csv.split("\r\n");
    expect(header).toContain("Résumé");
    expect(row).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
  });
});
