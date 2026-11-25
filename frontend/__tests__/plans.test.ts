import { describe, expect, it } from "vitest";
import { PRODUCT_DESCRIPTION_MAX, SUBSCRIPTION_PLANS, formatPlanPrice, getImageLimit, hiddenProductCount, productDescriptionError } from "@/lib/types";

describe("paliers", () => {
  it("STANDARD est gratuit ; PREMIUM et VIP gardent leurs prix", () => {
    const prices = Object.fromEntries(SUBSCRIPTION_PLANS.map((plan) => [plan.tier, plan.price]));
    expect(prices).toEqual({ STANDARD: 0, PREMIUM: 1500, VIP: 5000 });
  });

  it("affiche « Gratuit » au lieu de « 0 FCFA »", () => {
    expect(formatPlanPrice(0)).toBe("Gratuit");
    expect(formatPlanPrice(1500)).toMatch(/^1\s500 FCFA$/);
  });
});

describe("getImageLimit", () => {
  it("1 photo en STANDARD, 5 en PREMIUM et VIP", () => {
    expect(getImageLimit("STANDARD")).toBe(1);
    expect(getImageLimit("PREMIUM")).toBe(5);
    expect(getImageLimit("VIP")).toBe(5);
  });

  it("1 photo par défaut sans palier", () => {
    expect(getImageLimit(null)).toBe(1);
    expect(getImageLimit(undefined)).toBe(1);
  });
});

describe("hiddenProductCount", () => {
  it("compte les produits au-delà de la limite du palier", () => {
    expect(hiddenProductCount(12, 5)).toBe(7);
    expect(hiddenProductCount(5, 5)).toBe(0);
    expect(hiddenProductCount(3, 10)).toBe(0);
  });

  it("ne renvoie jamais de nombre négatif", () => {
    expect(hiddenProductCount(0, 5)).toBe(0);
    expect(hiddenProductCount(2, -1)).toBe(2);
  });
});

describe("description des produits", () => {
  it("accepte jusqu'à 350 caractères", () => {
    expect(PRODUCT_DESCRIPTION_MAX).toBe(350);
    expect(productDescriptionError("a".repeat(350))).toBeNull();
    expect(productDescriptionError("  Belle jupe en satin  ")).toBeNull();
  });

  it("refuse une description vide ou trop longue", () => {
    expect(productDescriptionError("   ")).toContain("Ajoutez une description");
    expect(productDescriptionError("a".repeat(351))).toContain("350 caractères");
  });
});
