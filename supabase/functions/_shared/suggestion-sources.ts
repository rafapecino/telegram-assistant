// De dónde salen las sugerencias que se notifican. Cada fuente calcula con los datos de ahora; el motor decide si se
// envían. El prefijo dice a qué fuente pertenece cada clave guardada.
import { conflictNotices } from "./agenda-conflicts.ts";
import { bankConsentNotices } from "./bank-connection.ts";
import { birthdayNotices, newsNotices, restockNotices, weightNotices } from "./crossed-notices.ts";
import { departureNotices, gapNotices } from "./day-plan.ts";
import { lateGoals } from "./goals.ts";
import { loadOpenTasks, taskCandidate } from "./home.ts";
import { expiryNotices } from "./expiries.ts";
import { orderNotices } from "./orders.ts";
import { patternNotices } from "./patterns.ts";
import { ruleNotices } from "./rule-evaluation.ts";
import type { NamedGenerator } from "./suggestion-engine.ts";
import { renewalNotices } from "./subscriptions.ts";

const MIN_DAYS_LATE = 2;

/** Una tarea de ayer aún no es noticia: se avisa cuando se ha quedado atrás de verdad. */
const lateTasks: NamedGenerator = {
  name: "tareas atrasadas",
  topic: "tasks",
  prefix: "task:",
  generate: async ({ db, today }) => {
    const limit = Date.parse(today) - MIN_DAYS_LATE * 86_400_000;
    return (await loadOpenTasks(db, today)).filter((task) => Date.parse(task.scheduled_on) <= limit)
      .map((task) => ({ ...taskCandidate(task, today), topic: "tasks" }));
  },
};

export const SUGGESTION_SOURCES: NamedGenerator[] = [
  lateTasks,
  { name: "renovaciones", topic: "explicit", prefix: "subscription:", generate: renewalNotices },
  { name: "automatizaciones", topic: "explicit", prefix: "rule:", generate: ruleNotices },
  { name: "salidas", topic: "departures", prefix: "departure:", generate: departureNotices },
  { name: "huecos", topic: "habit_gaps", prefix: "habit_gap:", generate: gapNotices },
  { name: "choques de agenda", topic: "conflicts", prefix: "conflict:", generate: conflictNotices },
  { name: "vencimientos", topic: "explicit", prefix: "document:", generate: expiryNotices },
  { name: "permiso del banco", topic: "explicit", prefix: "bank-consent:", generate: bankConsentNotices },
  { name: "pedidos", topic: "orders", prefix: "order:", generate: orderNotices },
  { name: "cumpleaños", topic: "birthdays", prefix: "birthday:", generate: birthdayNotices },
  { name: "reposición", topic: "restock", prefix: "restock:", generate: restockNotices },
  { name: "noticias", topic: "news", prefix: "news:", generate: newsNotices },
  { name: "peso", topic: "weight", prefix: "weight:", generate: weightNotices },
  { name: "costumbres", topic: "patterns", prefix: "pattern:", generate: patternNotices },
  { name: "objetivos", topic: "goals", prefix: "goal:", generate: lateGoals },
];
