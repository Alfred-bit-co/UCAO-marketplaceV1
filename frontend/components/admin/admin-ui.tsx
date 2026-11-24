import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Briques visuelles du centre de pilotage : fond crème, grandes cartes arrondies,
 * pastilles et boutons ronds, aux couleurs UCAO (bleu marine et bordeaux), mode sombre inclus.
 */

export const ADMIN_PAGE_BG = "bg-[#f5f1ea] text-ucao-ink dark:bg-[#071426] dark:text-white";

export const CARD =
  "rounded-[28px] border border-black/[0.05] bg-white shadow-[0_1px_2px_rgba(30,42,110,0.04),0_18px_40px_-28px_rgba(30,42,110,0.35)] dark:border-white/[0.06] dark:bg-[#0f2036]";

export const SOFT = "bg-[#f5f1ea] dark:bg-[#132238]";

export const PILL_PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ucao-navy px-5 text-sm font-semibold text-white transition hover:bg-ucao-navy/90 disabled:opacity-60 dark:bg-white dark:text-ucao-navy dark:hover:bg-white/90";

export const PILL_GHOST =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-black/10 bg-white/60 px-5 text-sm font-semibold text-ucao-ink transition hover:border-ucao-red hover:text-ucao-red disabled:opacity-60 dark:border-white/15 dark:bg-white/5 dark:text-white dark:hover:border-[#ff9aa0] dark:hover:text-[#ff9aa0]";

export const PILL_ACCENT =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ucao-red px-5 text-sm font-semibold text-white transition hover:bg-ucao-red/90 disabled:opacity-60";

export const ICON_BUTTON =
  "grid size-11 place-items-center rounded-full border border-black/[0.06] bg-white text-ucao-ink transition hover:border-ucao-red hover:text-ucao-red dark:border-white/10 dark:bg-[#0f2036] dark:text-white dark:hover:text-[#ff9aa0]";

export function Card({ className, children, as: Tag = "article" }: { className?: string; children: ReactNode; as?: "article" | "section" | "div" }) {
  return <Tag className={cn(CARD, className)}>{children}</Tag>;
}

export function CardTitle({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-ucao-muted dark:text-[#a8b8cc]">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { key: T; label: string; count?: number }[];
  value: T;
  onChange: (key: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-[0_1px_2px_rgba(30,42,110,0.05)] [scrollbar-width:none] dark:bg-[#0f2036]">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          onClick={() => onChange(item.key)}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium transition",
            value === item.key
              ? "bg-ucao-navy text-white dark:bg-white dark:text-ucao-navy"
              : "text-ucao-muted hover:bg-[#f5f1ea] hover:text-ucao-ink dark:text-[#a8b8cc] dark:hover:bg-white/5 dark:hover:text-white",
          )}
        >
          {item.label}
          {item.count !== undefined && item.count > 0 && (
            <span className={cn("rounded-full px-1.5 text-[11px] font-bold", value === item.key ? "bg-white/20" : "bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]")}>
              {item.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, count }: { active: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition",
        active
          ? "bg-ucao-navy text-white dark:bg-white dark:text-ucao-navy"
          : "bg-[#f5f1ea] text-ucao-muted hover:text-ucao-ink dark:bg-white/5 dark:text-[#a8b8cc] dark:hover:text-white",
      )}
    >
      {children}
      {count !== undefined && <span className={cn("text-[11px] font-semibold", active ? "text-white/70 dark:text-ucao-navy/70" : "text-ucao-muted/80")}>{count}</span>}
    </button>
  );
}

/** Variation « ↑ 12 % sur 7 jours » (vert si hausse, bordeaux si baisse). */
export function Delta({ value, hint }: { value: number | null; hint: string }) {
  if (value === null) return <p className="mt-1 text-xs text-ucao-muted dark:text-[#a8b8cc]">{hint}</p>;
  const up = value >= 0;
  return (
    <p className="mt-1 text-xs text-ucao-muted dark:text-[#a8b8cc]">
      <span className={cn("font-semibold", up ? "text-ucao-success" : "text-ucao-red dark:text-[#ff9aa0]")}>
        {up ? "↑" : "↓"} {Math.abs(value)} %
      </span>{" "}
      {hint}
    </p>
  );
}

export function LiveDot({ status }: { status: "connecting" | "live" | "polling" }) {
  const label = status === "live" ? "En direct" : status === "connecting" ? "Connexion…" : "Actualisation auto";
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-ucao-ink shadow-sm dark:bg-[#0f2036] dark:text-white" role="status">
      <span className="relative flex size-2.5">
        {status === "live" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-ucao-success opacity-60" />}
        <span className={cn("relative inline-flex size-2.5 rounded-full", status === "live" ? "bg-ucao-success" : status === "connecting" ? "bg-amber-400" : "bg-slate-400")} />
      </span>
      {label}
    </span>
  );
}

export function initials(name: string | null | undefined): string {
  return (name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

export function Avatar({ name, className }: { name: string | null | undefined; className?: string }) {
  return (
    <span className={cn("grid size-10 shrink-0 place-items-center rounded-full bg-[#ece4d8] text-sm font-semibold text-ucao-ink dark:bg-[#1b2d47] dark:text-white", className)}>
      {initials(name)}
    </span>
  );
}
