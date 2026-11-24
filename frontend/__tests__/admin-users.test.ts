import { describe, expect, it } from "vitest";
import {
  adminWhatsAppMessage,
  adminWhatsAppUrl,
  daysUntil,
  estimateGrantExpiry,
  expiresWithin,
  formatPhone,
  expiryLabel,
  filterUsers,
  isValidGrantDays,
  totalCollected,
  type AdminUserOverview,
} from "@/lib/admin-users";

const NOW = Date.parse("2026-11-22T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(NOW + days * DAY).toISOString();

function user(overrides: Partial<AdminUserOverview> = {}): AdminUserOverview {
  return {
    id: "u1",
    full_name: "Koffi Mensah",
    email: "koffi@example.com",
    phone: "+228 90 00 00 00",
    role: "ACHETEUR",
    subscription_tier: null,
    subscription_expires_at: null,
    is_active: true,
    has_student_card: true,
    verification_status: "pending",
    account_type: "etudiant",
    signup_provider: "email",
    created_at: "2026-11-01T00:00:00Z",
    subscription_source: null,
    last_paid_at: null,
    total_paid: 0,
    abandoned_payment_at: null,
    ...overrides,
  };
}

describe("dans X j", () => {
  it("arrondit au jour supérieur et signale une date passée", () => {
    expect(daysUntil(inDays(3), NOW)).toBe(3);
    expect(daysUntil(new Date(NOW + 5 * 60 * 60 * 1000).toISOString(), NOW)).toBe(1);
    expect(expiryLabel(inDays(3), NOW)).toBe("dans 3 j");
    expect(expiryLabel(inDays(-1), NOW)).toBe("Expiré");
    expect(expiryLabel(null, NOW)).toBeNull();
    expect(daysUntil("pas une date", NOW)).toBeNull();
  });
});

describe("filtre « Expirent ≤ 7 j »", () => {
  it("garde seulement les vendeurs encore actifs qui expirent dans les 7 jours", () => {
    expect(expiresWithin(user({ role: "VENDEUR", subscription_expires_at: inDays(5) }), 7, NOW)).toBe(true);
    expect(expiresWithin(user({ role: "VENDEUR", subscription_expires_at: inDays(7) }), 7, NOW)).toBe(true);
    expect(expiresWithin(user({ role: "VENDEUR", subscription_expires_at: inDays(8) }), 7, NOW)).toBe(false);
    expect(expiresWithin(user({ role: "VENDEUR", subscription_expires_at: inDays(-2) }), 7, NOW)).toBe(false);
    expect(expiresWithin(user({ role: "ACHETEUR", subscription_expires_at: inDays(2) }), 7, NOW)).toBe(false);
  });

  it("s'applique dans filterUsers avec la recherche", () => {
    const users = [
      user({ id: "a", full_name: "Ama", role: "VENDEUR", subscription_expires_at: inDays(2) }),
      user({ id: "b", full_name: "Béa", role: "VENDEUR", subscription_expires_at: inDays(20) }),
      user({ id: "c", full_name: "Cyr", role: "ACHETEUR" }),
    ];
    expect(filterUsers(users, "expirent", "", {}, NOW).map((item) => item.id)).toEqual(["a"]);
    expect(filterUsers(users, "vendeurs", "", {}, NOW).map((item) => item.id)).toEqual(["a", "b"]);
    expect(filterUsers(users, "tous", "bea", {}, NOW).map((item) => item.id)).toEqual(["b"]);
    expect(filterUsers(users, "doublons", "", { c: { strong: true } }, NOW).map((item) => item.id)).toEqual(["c"]);
  });

  it("ne compte jamais le personnel comme « sans carte »", () => {
    const users = [
      user({ id: "s", has_student_card: false, account_type: "personnel" }),
      user({ id: "e", has_student_card: false }),
    ];
    expect(filterUsers(users, "sans-carte", "", {}, NOW).map((item) => item.id)).toEqual(["e"]);
  });
});

describe("lien WhatsApp", () => {
  it("nettoie le numéro et encode le message", () => {
    const url = adminWhatsAppUrl(user({ phone: "+228 90 12-34 56" }));
    expect(url).toMatch(/^https:\/\/wa\.me\/22890123456\?text=/);
    const text = decodeURIComponent((url as string).split("?text=")[1]);
    expect(text).toBe("Salut Koffi 👋 C'est Alfred, de UCAO Marketplace.");
    expect(url).not.toContain(" ");
  });

  it("relance le paiement abandonné, et rien sans téléphone", () => {
    expect(adminWhatsAppMessage(user({ abandoned_payment_at: inDays(-1) }))).toContain("ton paiement n'est pas allé au bout");
    expect(adminWhatsAppUrl(user({ phone: null }))).toBeNull();
    expect(adminWhatsAppUrl(user({ phone: "  " }))).toBeNull();
  });
});

describe("abonnement offert", () => {
  it("prolonge le même palier encore actif, sinon repart de maintenant", () => {
    const vip = user({ subscription_tier: "VIP", subscription_expires_at: inDays(10) });
    expect(estimateGrantExpiry(vip, "VIP", 30, NOW).getTime()).toBe(NOW + 40 * DAY);
    expect(estimateGrantExpiry(vip, "STANDARD", 30, NOW).getTime()).toBe(NOW + 30 * DAY);
    expect(estimateGrantExpiry(user(), "PREMIUM", 7, NOW).getTime()).toBe(NOW + 7 * DAY);
  });

  it("accepte 1 à 90 jours entiers seulement", () => {
    expect([1, 30, 90].every(isValidGrantDays)).toBe(true);
    expect([0, 91, 2.5, Number.NaN].some(isValidGrantDays)).toBe(false);
  });
});

describe("Encaissé", () => {
  it("additionne total_paid en ignorant les valeurs vides", () => {
    expect(totalCollected([{ total_paid: 500 }, { total_paid: 1500 }, { total_paid: null }])).toBe(2000);
  });
});

describe("formatPhone", () => {
  it("espace les numéros togolais et béninois", () => {
    expect(formatPhone("+22893949133")).toBe("+228 93 94 91 33");
    expect(formatPhone("+229 90 12 34 56")).toBe("+229 90 12 34 56");
  });

  it("laisse les autres formats lisibles", () => {
    expect(formatPhone("+33612345678")).toBe("+33612345678");
    expect(formatPhone("  ")).toBe("");
    expect(formatPhone(null)).toBe("");
  });
});
