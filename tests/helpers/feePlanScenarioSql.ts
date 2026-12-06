import type { ResultSetHeader } from "mysql2/promise";

/**
 * Fee-plan / spot-hold SQL for scenario DBs. Default world: legacy events (no fee plan, card only),
 * organizer on the Stripe rail, no OXXO/SPEI holds. Returns null when the query isn't ours.
 */
export function handleFeePlanScenarioSql(q: string): [unknown, unknown[]] | null {
  const ok = (affectedRows = 0): [unknown, unknown[]] => [{ insertId: 0, affectedRows } as ResultSetHeader, []];

  if (q.includes("select fee_plan_id, enabled_payment_methods from events")) {
    return [[{ fee_plan_id: null, enabled_payment_methods: null }], []];
  }
  if (q.includes("from fee_plans")) return [[], []];
  if (q.includes("select o.fee_plan_id from organizers o")) return [[], []];
  if (q.includes("select payout_rail from organizers")) return [[{ payout_rail: "stripe" }], []];
  if (q.includes("update events set fee_plan_id")) return ok(0);
  if (q.includes("update events set enabled_payment_methods")) return ok(1);
  if (q.includes("update payments set fee_plan_id")) return ok(0);
  if (q.includes("payment_capacity_holds")) {
    return q.trimStart().startsWith("select") ? [[{ held: 0 }], []] : ok(0);
  }
  return null;
}
