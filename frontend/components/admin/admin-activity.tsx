"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Crown, HandCoins, Package, Search, Shield, ShieldCheck, UserPlus } from "@/lib/icons";
import {
  ACTIVITY_CATEGORIES,
  CATEGORY_LABEL,
  activityPerDay,
  activityToCsv,
  filterActivity,
  readableDetails,
  timeAgo,
  type ActivityCategory,
  type ActivityEvent,
} from "@/lib/activity";
import { cn } from "@/lib/utils";
import { CARD, Chip, PILL_GHOST, SOFT } from "./admin-ui";

const CATEGORY_STYLE: Record<ActivityCategory, { Icon: typeof Crown; className: string }> = {
  compte: { Icon: UserPlus, className: "bg-ucao-navy-soft text-ucao-navy dark:bg-[#142b4a] dark:text-white" },
  abonnement: { Icon: Crown, className: "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300" },
  paiement: { Icon: HandCoins, className: "bg-ucao-success-soft text-ucao-success dark:bg-[#12352a]" },
  moderation: { Icon: ShieldCheck, className: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
  catalogue: { Icon: Package, className: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
  admin: { Icon: Shield, className: "bg-ucao-red-soft text-ucao-red dark:bg-[#3a171d] dark:text-[#ff9aa0]" },
};

function CategoryIcon({ category, size = "size-10" }: { category: ActivityCategory; size?: string }) {
  const style = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.admin;
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full", size, style.className)}>
      <style.Icon size={17} aria-hidden="true" />
    </span>
  );
}

function formatDateTime(date: string): string {
  return new Date(date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
}

/** Message affiché tant que le SQL du journal n'a pas été lancé. */
export function ActivityUnavailable() {
  return (
    <p className={cn("rounded-[20px] p-5 text-sm text-ucao-muted dark:text-[#a8b8cc]", SOFT)}>
      L&apos;historique sera disponible dès que le journal d&apos;activité sera activé dans la base. En attendant, le tableau de bord
      s&apos;actualise tout seul toutes les 30 secondes.
    </p>
  );
}

/** Tableau de bord : activité récente (liste à gauche, détail à droite). */
export function ActivityInbox({ events, unavailable, onOpenHistory }: { events: ActivityEvent[]; unavailable: boolean; onOpenHistory: () => void }) {
  const [category, setCategory] = useState<ActivityCategory | "tous">("tous");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const visible = useMemo(() => filterActivity(events, category, "").slice(0, 8), [events, category]);
  const selected = visible.find((event) => event.id === selectedId) ?? visible[0] ?? null;
  const counts = useMemo(() => {
    const result: Record<string, number> = { tous: events.length };
    for (const event of events) result[event.category] = (result[event.category] ?? 0) + 1;
    return result;
  }, [events]);

  return (
    <section className={cn(CARD, "p-5 sm:p-7")} aria-labelledby="activity-inbox-title">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="activity-inbox-title" className="mr-2 text-xl font-semibold">Activité récente</h2>
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {ACTIVITY_CATEGORIES.filter((item) => item.key === "tous" || counts[item.key]).map((item) => (
            <Chip key={item.key} active={category === item.key} onClick={() => { setCategory(item.key); setSelectedId(null); }} count={counts[item.key] ?? 0}>
              {item.label}
            </Chip>
          ))}
        </div>
        <button type="button" className={cn(PILL_GHOST, "ml-auto min-h-9 px-4 text-[13px]")} onClick={onOpenHistory}>
          Tout l&apos;historique →
        </button>
      </div>

      <div className="mt-5 border-t border-black/[0.06] pt-5 dark:border-white/[0.06]">
        {unavailable ? (
          <ActivityUnavailable />
        ) : visible.length === 0 ? (
          <p className={cn("rounded-[20px] p-5 text-sm text-ucao-muted", SOFT)}>Aucune activité pour le moment.</p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
            <ul className="space-y-1.5">
              {visible.map((event) => {
                const active = selected?.id === event.id;
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(event.id)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-[20px] border-l-[3px] px-3 py-3 text-left transition",
                        active ? "border-ucao-red bg-[#f5f1ea] dark:bg-[#132238]" : "border-transparent hover:bg-[#f5f1ea]/70 dark:hover:bg-white/5",
                      )}
                    >
                      <CategoryIcon category={event.category} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{event.summary}</span>
                        <span className="block truncate text-xs text-ucao-muted dark:text-[#a8b8cc]">
                          {CATEGORY_LABEL[event.category]} · {timeAgo(event.created_at)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {selected && <ActivityDetail event={selected} />}
          </div>
        )}
      </div>
    </section>
  );
}

function ActivityDetail({ event }: { event: ActivityEvent }) {
  const details = readableDetails(event.details);
  return (
    <div className={cn("rounded-[24px] p-5 sm:p-6", SOFT)}>
      <div className="flex items-start gap-4">
        <CategoryIcon category={event.category} size="size-14" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-ucao-muted dark:text-[#a8b8cc]">{CATEGORY_LABEL[event.category]}</p>
          <p className="mt-0.5 text-lg font-semibold leading-snug">{event.summary}</p>
          <p className="mt-1 text-sm text-ucao-red dark:text-[#ff9aa0]">{formatDateTime(event.created_at)}</p>
        </div>
      </div>
      <dl className="mt-5 grid overflow-hidden rounded-[20px] bg-white text-sm sm:grid-cols-2 dark:bg-[#0f2036]">
        <div className="border-b border-black/[0.05] p-4 dark:border-white/[0.06] sm:border-r">
          <dt className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Fait par</dt>
          <dd className="mt-1 font-medium">{event.actor_name || "Système"}</dd>
        </div>
        <div className="border-b border-black/[0.05] p-4 dark:border-white/[0.06]">
          <dt className="text-xs text-ucao-muted dark:text-[#a8b8cc]">Concerne</dt>
          <dd className="mt-1 font-medium">{event.target_name || "—"}</dd>
        </div>
        {details.map((item, index) => (
          <div key={item.label} className={cn("border-b border-black/[0.05] p-4 dark:border-white/[0.06]", index % 2 === 0 && "sm:border-r")}>
            <dt className="text-xs text-ucao-muted dark:text-[#a8b8cc]">{item.label}</dt>
            <dd className="mt-1 break-words font-medium">{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ucao-muted dark:text-[#a8b8cc]">Événement n° {event.id} · enregistré par la base, non modifiable.</p>
    </div>
  );
}

/** Graphique « Activité en direct » : événements par jour sur 14 jours (se met à jour à chaque nouvel événement). */
export function LiveActivityChart({ events, unavailable }: { events: ActivityEvent[]; unavailable: boolean }) {
  const data = useMemo(() => activityPerDay(events, 14), [events]);
  const today = data[data.length - 1]?.count ?? 0;
  const total = data.reduce((sum, item) => sum + item.count, 0);
  return (
    <div className="flex h-full flex-col">
      <p className="text-4xl font-semibold tracking-tight">
        {today}
        <span className="ml-2 text-sm font-normal text-ucao-muted dark:text-[#a8b8cc]">aujourd&apos;hui · {total} sur 14 jours</span>
      </p>
      <div className="mt-4 h-[200px] flex-1">
        {unavailable ? (
          <div className={cn("grid h-full place-items-center rounded-[20px] p-4 text-center text-sm text-ucao-muted", SOFT)}>Disponible dès l&apos;activation du journal.</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 4, left: -28, bottom: 0 }}>
              <defs>
                <linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#7a1e2d" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#7a1e2d" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="rgba(99,112,131,0.15)" />
              <XAxis dataKey="day" tick={{ fill: "#8a94a3", fontSize: 11 }} axisLine={false} tickLine={false} interval={2} />
              <YAxis allowDecimals={false} tick={{ fill: "#8a94a3", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ stroke: "#7a1e2d", strokeOpacity: 0.2 }}
                contentStyle={{ borderRadius: 14, border: "none", boxShadow: "0 10px 30px -12px rgba(30,42,110,0.35)", fontSize: 13 }}
                formatter={(value) => [`${value} événement(s)`, ""]}
                labelFormatter={(label) => String(label)}
              />
              <Area type="monotone" dataKey="count" stroke="#7a1e2d" strokeWidth={2.5} fill="url(#activityFill)" isAnimationActive />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** Onglet Historique : tout le journal, filtres, recherche, chargement progressif et export CSV. */
export function ActivityHistory({
  events,
  unavailable,
  error,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  events: ActivityEvent[];
  unavailable: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const [category, setCategory] = useState<ActivityCategory | "tous">("tous");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const visible = useMemo(() => filterActivity(events, category, search), [events, category, search]);

  function exportCsv() {
    // BOM UTF-8 : Excel affiche correctement les accents.
    const blob = new Blob(["﻿" + activityToCsv(visible)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `historique-ucao-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={cn(CARD, "p-5 sm:p-7")} aria-labelledby="history-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="history-title" className="text-xl font-semibold">Historique</h2>
          <p className="mt-1 text-sm text-ucao-muted dark:text-[#a8b8cc]">
            Chaque action est enregistrée par la base : qui, quoi, sur qui, et quand. Le journal ne peut être ni modifié ni effacé depuis le site.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ucao-muted" size={16} />
            <span className="sr-only">Rechercher dans l&apos;historique</span>
            <input
              className="min-h-10 w-64 rounded-full border border-black/10 bg-white py-2 pl-10 pr-4 text-sm outline-none transition focus:border-ucao-navy dark:border-white/10 dark:bg-[#132238]"
              type="search"
              placeholder="Nom, action…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <button type="button" className={cn(PILL_GHOST, "min-h-10 px-4 text-[13px]")} onClick={exportCsv} disabled={visible.length === 0}>
            Exporter (CSV)
          </button>
        </div>
      </div>

      <div className="mt-4 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {ACTIVITY_CATEGORIES.map((item) => (
          <Chip key={item.key} active={category === item.key} onClick={() => setCategory(item.key)}>
            {item.label}
          </Chip>
        ))}
        <span className="ml-auto self-center whitespace-nowrap pl-3 text-xs text-ucao-muted dark:text-[#a8b8cc]">{visible.length} événement{visible.length > 1 ? "s" : ""}</span>
      </div>

      <div className="mt-5">
        {unavailable ? (
          <ActivityUnavailable />
        ) : error ? (
          <p className="notice notice-error" role="alert">{error}</p>
        ) : visible.length === 0 ? (
          <p className={cn("rounded-[20px] p-5 text-sm text-ucao-muted", SOFT)}>Aucun événement ne correspond.</p>
        ) : (
          <ol className="relative space-y-1 before:absolute before:bottom-3 before:left-[19px] before:top-3 before:w-px before:bg-black/[0.07] dark:before:bg-white/10">
            {visible.map((event) => {
              const open = openId === event.id;
              const details = open ? readableDetails(event.details) : [];
              return (
                <li key={event.id} className="relative">
                  <button type="button" onClick={() => setOpenId(open ? null : event.id)} aria-expanded={open} className="flex w-full items-start gap-3 rounded-[20px] px-0 py-2.5 text-left transition hover:bg-[#f5f1ea]/60 dark:hover:bg-white/5 sm:pr-3">
                    <CategoryIcon category={event.category} />
                    <span className="min-w-0 flex-1 pt-0.5">
                      <span className="block text-sm font-medium">{event.summary}</span>
                      <span className="block text-xs text-ucao-muted dark:text-[#a8b8cc]">
                        {formatDateTime(event.created_at)} · par {event.actor_name || "Système"}
                      </span>
                    </span>
                    <span className="hidden shrink-0 pt-1 text-xs text-ucao-muted sm:inline">{timeAgo(event.created_at)}</span>
                  </button>
                  {open && (
                    <dl className={cn("mb-2 ml-[52px] grid gap-x-6 gap-y-2 rounded-[18px] p-4 text-sm sm:grid-cols-2", SOFT)}>
                      <div><dt className="text-xs text-ucao-muted">Concerne</dt><dd className="font-medium">{event.target_name || "—"}</dd></div>
                      <div><dt className="text-xs text-ucao-muted">Code</dt><dd className="font-mono text-xs">{event.action} · n° {event.id}</dd></div>
                      {details.map((item) => (
                        <div key={item.label}><dt className="text-xs text-ucao-muted">{item.label}</dt><dd className="break-words font-medium">{item.value}</dd></div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {!unavailable && hasMore && (
          <div className="mt-5 text-center">
            <button type="button" className={PILL_GHOST} onClick={onLoadMore} disabled={loadingMore}>
              {loadingMore ? "Chargement…" : "Voir les événements plus anciens"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
