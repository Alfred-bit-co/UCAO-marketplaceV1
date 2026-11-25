import { describe, expect, it } from "vitest";
import { isPhoneGateExempt, needsPhone } from "@/lib/phone-gate";

describe("numéro WhatsApp obligatoire", () => {
  it("demande le numéro à tout compte connecté qui n'en a pas (Google compris)", () => {
    expect(needsPhone({ role: "ACHETEUR", phone: null })).toBe(true);
    expect(needsPhone({ role: "VENDEUR", phone: "   " })).toBe(true);
    expect(needsPhone({ role: "ACHETEUR", phone: "+22892982926" })).toBe(false);
  });

  it("ne bloque ni les visiteurs ni le propriétaire du site", () => {
    expect(needsPhone(null)).toBe(false);
    expect(needsPhone({ role: "ADMIN", phone: null })).toBe(false);
  });

  it("laisse passer les pages qui recueillent déjà le numéro et les pages légales", () => {
    for (const path of ["/verification-carte", "/devenir-vendeur", "/compte-personnel", "/conditions-generales", "/login", "/auth/callback"]) {
      expect(isPhoneGateExempt(path)).toBe(true);
    }
    for (const path of ["/", "/products", "/products/123", "/dashboard", "/profil", "/clubs"]) {
      expect(isPhoneGateExempt(path)).toBe(false);
    }
    expect(isPhoneGateExempt("/loginx")).toBe(false);
  });
});
