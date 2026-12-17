import { useTranslation } from "react-i18next";
import type { EventCommunitySummary } from "@shared/eventCommunity";
import { cn } from "@/lib/utils";

/** "Comunidad" card: gender split, age groups, where runners come from, teams and groups. */
export default function EventCommunityCard({ community, numLocale }: { community: EventCommunitySummary; numLocale: string }) {
  const { t } = useTranslation();
  const n = (v: number) => v.toLocaleString(numLocale);
  const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 100) : 0);
  const total = community.total;
  const g = community.gender;
  const known = g.female + g.male + g.other;
  const maxAge = Math.max(1, ...community.age_groups.map((a) => a.count));
  const placed = community.local_count + community.visitor_count;

  if (total === 0) {
    return <p className="text-sm text-muted-foreground">{t("staffPortal.eventOverview.community.empty")}</p>;
  }

  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4" data-testid="overview-community">
      {/* Gender */}
      <div>
        <Sub>{t("staffPortal.eventOverview.community.gender")}</Sub>
        <div className="flex h-3 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: `${pct(g.female, total)}%` }} />
          <div className="h-full bg-foreground/80" style={{ width: `${pct(g.male, total)}%` }} />
          <div className="h-full bg-accent" style={{ width: `${pct(g.other, total)}%` }} />
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          <Legend dot="bg-primary" label={t("staffPortal.eventOverview.community.female")} value={`${n(g.female)} · ${pct(g.female, total)}%`} testId="community-female" />
          <Legend dot="bg-foreground/80" label={t("staffPortal.eventOverview.community.male")} value={`${n(g.male)} · ${pct(g.male, total)}%`} testId="community-male" />
          {g.other > 0 ? <Legend dot="bg-accent" label={t("staffPortal.eventOverview.community.other")} value={n(g.other)} /> : null}
          {known < total ? <Legend dot="bg-muted" label={t("staffPortal.eventOverview.community.unknown")} value={n(total - known)} /> : null}
        </ul>
      </div>

      {/* Ages */}
      <div>
        <Sub>
          {t("staffPortal.eventOverview.community.ages")}
          {community.average_age != null ? (
            <span className="ml-1 font-normal">· {t("staffPortal.eventOverview.community.avgAge", { age: community.average_age.toLocaleString(numLocale) })}</span>
          ) : null}
        </Sub>
        <div className="flex h-24 items-end gap-1.5">
          {community.age_groups.map((a) => (
            <div key={a.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1" data-testid={`community-age-${a.key}`}>
              <span className="text-[11px] font-semibold tabular-nums">{a.count > 0 ? n(a.count) : ""}</span>
              <div className="w-full rounded-t-md bg-primary/80" style={{ height: a.count > 0 ? `${Math.max(6, (a.count / maxAge) * 70)}%` : "2px" }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5">
          {community.age_groups.map((a) => (
            <span key={a.key} className="flex-1 text-center text-[10px] text-muted-foreground">
              {t(`staffPortal.eventOverview.community.ageGroups.${a.key}`)}
            </span>
          ))}
        </div>
      </div>

      {/* Origin */}
      <div>
        <Sub>{t("staffPortal.eventOverview.community.origin")}</Sub>
        {placed > 0 ? (
          <p className="mb-2 text-sm" data-testid="community-local">
            <b>{pct(community.local_count, placed)}%</b> {t("staffPortal.eventOverview.community.local")} ·{" "}
            <b>{pct(community.visitor_count, placed)}%</b> {t("staffPortal.eventOverview.community.visitors")}
          </p>
        ) : null}
        <TopList items={community.top_states.length > 0 ? community.top_states : community.top_cities} total={total} numLocale={numLocale} testId="community-places" />
        {community.top_states.length > 0 && community.top_cities.length > 0 ? (
          <p className="mt-2 truncate text-xs text-muted-foreground">
            {t("staffPortal.eventOverview.community.topCities")}: {community.top_cities.slice(0, 3).map((c) => `${c.name} (${n(c.count)})`).join(", ")}
          </p>
        ) : null}
        {placed === 0 && community.top_cities.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("staffPortal.eventOverview.community.noOrigin")}</p>
        ) : null}
      </div>

      {/* Teams & groups */}
      <div>
        <Sub>{t("staffPortal.eventOverview.community.teams")}</Sub>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Stat value={n(community.group_orders)} label={t("staffPortal.eventOverview.community.groupOrders", { count: community.group_orders })} testId="community-groups" />
          <Stat value={n(community.runners_in_groups)} label={t("staffPortal.eventOverview.community.runnersInGroups", { count: community.runners_in_groups })} />
        </div>
        {community.teams.length > 0 ? (
          <TopList items={community.teams} total={total} numLocale={numLocale} testId="community-teams" />
        ) : (
          <p className="text-xs text-muted-foreground">{t("staffPortal.eventOverview.community.noTeams")}</p>
        )}
      </div>
    </div>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return <div className="mb-3 text-xs font-semibold text-muted-foreground">{children}</div>;
}

function Legend({ dot, label, value, testId }: { dot: string; label: string; value: string; testId?: string }) {
  return (
    <li className="flex items-center justify-between gap-2" data-testid={testId}>
      <span className="inline-flex items-center gap-2">
        <span className={cn("h-2.5 w-2.5 rounded-full", dot)} />
        {label}
      </span>
      <span className="tabular-nums text-muted-foreground">{value}</span>
    </li>
  );
}

function Stat({ value, label, testId }: { value: string; label: string; testId?: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2" data-testid={testId}>
      <div className="text-lg font-extrabold tabular-nums">{value}</div>
      <div className="text-[11px] leading-tight text-muted-foreground">{label}</div>
    </div>
  );
}

function TopList({ items, total, numLocale, testId }: { items: Array<{ name: string; count: number }>; total: number; numLocale: string; testId: string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {items.slice(0, 5).map((i) => (
        <li key={i.name} className="text-sm">
          <div className="flex justify-between gap-2">
            <span className="truncate">{i.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {i.count.toLocaleString(numLocale)} · {total > 0 ? Math.round((i.count / total) * 100) : 0}%
            </span>
          </div>
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary/70" style={{ width: `${(i.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
