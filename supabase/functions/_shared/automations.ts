// Lo que enseña la sección «Automatizaciones»: ajustes, sugerencias abiertas y cómo van funcionando.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { check } from "./candidates.ts";
import { madridClock } from "./madrid-time.ts";
import { activeMode, dailyLimit, isQuietTime, loadPreferences, MODES, TOPICS } from "./preferences.ts";
import { type Suggestion, SUGGESTION_COLUMNS } from "./suggestions.ts";

const METRIC_DAYS = 30;
const MS_PER_MINUTE = 60_000;

interface Outcome {
  status: string;
  sent_at: string | null;
  resolved_at: string | null;
}

/** Solo recuentos y tiempos: ni textos ni importes. */
export function summarizeOutcomes(suggestions: Outcome[], deliveries: { status: string }[]) {
  const count = (status: string) => suggestions.filter((suggestion) => suggestion.status === status).length;
  const minutes = suggestions.filter((suggestion) => suggestion.status === "done" && suggestion.sent_at)
    .map((suggestion) => (Date.parse(suggestion.resolved_at!) - Date.parse(suggestion.sent_at!)) / MS_PER_MINUTE)
    .sort((a, b) => a - b);
  const deliveryCount = (status: string) => deliveries.filter((delivery) => delivery.status === status).length;
  return {
    days: METRIC_DAYS,
    accepted: count("done"),
    dismissed: count("dismissed"),
    expired: count("expired"),
    deliveriesSent: deliveryCount("sent"),
    deliveriesFailed: deliveryCount("failed"),
    deliveriesUncertain: deliveryCount("uncertain"),
    medianMinutesToComplete: minutes.length ? Math.round(minutes[Math.floor(minutes.length / 2)]) : null,
  };
}

export async function loadAutomations(db: SupabaseClient, ownerId: string, now: Date) {
  const since = new Date(now.getTime() - METRIC_DAYS * 86_400_000).toISOString();
  const today = madridClock(now).localDate;
  const [preferences, open, outcomes, deliveries] = await Promise.all([
    loadPreferences(db, ownerId),
    db.from("suggestions").select(SUGGESTION_COLUMNS).eq("owner_id", ownerId).neq("topic", "home")
      .in("status", ["pending", "sent", "snoozed"]).order("priority", { ascending: false }).limit(50)
      .then((result) => check(result, "las sugerencias") as Suggestion[]),
    db.from("suggestions").select("status,sent_at,resolved_at").eq("owner_id", ownerId).gte("created_at", since)
      .limit(1000).then((result) => check(result, "el historial de sugerencias")),
    db.from("deliveries").select("status").eq("owner_id", ownerId).neq("kind", "engine").gte("created_at", since)
      .limit(1000).then((result) => check(result, "los envíos")),
  ]);
  return {
    preferences,
    topics: Object.entries(TOPICS).map(([id, label]) => ({ id, label })),
    modes: Object.entries(MODES).map(([id, label]) => ({ id, label })),
    activeMode: activeMode(preferences, today),
    dailyLimit: dailyLimit(preferences, today),
    isQuietNow: isQuietTime(preferences, now),
    suggestions: open,
    metrics: summarizeOutcomes(outcomes, deliveries),
  };
}
