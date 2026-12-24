import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { chartColor } from "@/lib/eventInsights";
import { cn } from "@/lib/utils";
import { MEXICO_STATES } from "@shared/mexicoPlaces";
import type { EventInsights } from "@shared/eventInsights";
import { ChartCard, Legend, RankBars, SectionTitle, SplitBar, useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights";
const WOMEN = chartColor(4);
const MEN = chartColor(2);
const TOP_STATES = 6;

function Pyramid({ data }: { data: EventInsights }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const max = Math.max(1, ...data.pyramid.flatMap((b) => [b.female, b.male]));
  const side = (n: number, color: string, left: boolean) => (
    <div className={cn("flex flex-1 items-center gap-1.5", left && "flex-row-reverse")}>
      {/* The number needs room next to the longest bar. */}
      <div className={cn("h-5 transition-[width] duration-700 motion-reduce:transition-none", left ? "rounded-l" : "rounded-r")} style={{ width: `calc((100% - 2rem) * ${n / max})`, background: color }} />
      <span className="text-xs tabular-nums">{n || ""}</span>
    </div>
  );
  return (
    <div>
      <div className="space-y-1">
        {[...data.pyramid].reverse().map((b) => (
          <div key={b.key} className="flex items-center gap-2 rounded hover:bg-muted/40">
            {side(b.female, WOMEN, true)}
            <span className="w-12 shrink-0 text-center text-xs text-muted-foreground">{b.key}</span>
            {side(b.male, MEN, false)}
          </div>
        ))}
      </div>
      <Legend
        items={[
          { label: `${t(`${K}.gender.female`)} · ${f.n(data.gender.female)}`, color: WOMEN },
          { label: `${t(`${K}.gender.male`)} · ${f.n(data.gender.male)}`, color: MEN },
        ]}
      />
      {data.gender.other > 0 || data.age_unknown > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {[
            data.gender.other > 0 ? t(`${K}.pyramid.otherNote`, { count: data.gender.other }) : null,
            data.age_unknown > 0 ? t(`${K}.pyramid.unknownNote`, { count: data.age_unknown }) : null,
          ].filter(Boolean).join(" ")}
        </p>
      ) : null}
    </div>
  );
}

function StateTiles({ data }: { data: EventInsights }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const [active, setActive] = useState<string | null>(null);
  const counts = useMemo(() => new Map(data.states.map((s) => [s.code, s.count])), [data.states]);
  const max = Math.max(1, ...counts.values());
  const cols = Math.max(...MEXICO_STATES.map((s) => s.col)) + 1;
  const shown = MEXICO_STATES.find((s) => s.code === active);
  return (
    <div>
      <p className="mb-2 min-h-5 text-sm" aria-live="polite" data-testid="state-readout">
        {shown ? (
          <><span className="font-semibold">{shown.name}</span>: {t(`${K}.runners`, { count: counts.get(shown.code) ?? 0 })}</>
        ) : (
          <span className="text-muted-foreground">{t(`${K}.states.tapHint`)}</span>
        )}
      </p>
      <div className="grid gap-0.5 sm:gap-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} onMouseLeave={() => setActive(null)}>
        {MEXICO_STATES.map((s) => {
          const n = counts.get(s.code) ?? 0;
          // Square root: one dominant state would otherwise leave every other tile looking empty.
          const a = n ? Math.round((0.15 + 0.85 * Math.sqrt(n / max)) * 100) / 100 : 0;
          return (
            <div
              key={s.code}
              data-state={s.code}
              title={`${s.name}: ${f.n(n)}`}
              onMouseEnter={() => setActive(s.code)}
              onClick={() => setActive(s.code)}
              className={cn(
                "flex aspect-square flex-col items-center justify-center rounded-md leading-none hover:ring-2 hover:ring-foreground/60",
                a > 0.75 ? "text-triboo-black" : n ? "text-foreground" : "text-muted-foreground",
              )}
              style={{ gridColumn: s.col + 1, gridRow: s.row + 1, background: n ? chartColor(1, a) : "hsl(var(--muted) / 0.5)" }}
            >
              <span className="text-[9px] font-medium sm:text-[11px]">{s.code}</span>
              {n ? <span className="mt-0.5 text-[10px] font-extrabold tabular-nums sm:text-sm">{f.n(n)}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AudienceSection({ data, fileName }: { data: EventInsights; fileName: string }) {
  const { t } = useTranslation();
  const n = data.totals.confirmed;
  const none = n === 0 ? t(`${K}.empty.people`) : null;
  const abroad = data.foreign.reduce((s, x) => s + x.count, 0);
  const others = data.states.slice(TOP_STATES).reduce((s, x) => s + x.count, 0);
  const stateRows = [
    ...data.states.slice(0, TOP_STATES).map((s) => ({ key: s.code, label: s.name, value: s.count })),
    ...(others ? [{ key: "others", label: t(`${K}.states.others`, { count: data.states.length - TOP_STATES }), value: others, muted: true }] : []),
    ...(abroad ? [{ key: "abroad", label: t(`${K}.states.abroad`), value: abroad, note: data.foreign.map((x) => `${x.name} ${x.count}`).join(" · ") }] : []),
    ...(data.location_unidentified ? [{ key: "unknown", label: t(`${K}.states.unidentified`), value: data.location_unidentified, muted: true }] : []),
  ];
  const noPlace = none ?? (data.states.length + data.foreign.length === 0 ? t(`${K}.empty.location`) : null);

  return (
    <div className="space-y-4" data-testid="insights-section-audience">
      <SectionTitle icon={<Users className="h-5 w-5" />} title={t(`${K}.sections.audience`)} />
      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          id="pyramid"
          title={t(`${K}.pyramid.title`)}
          hint={t(`${K}.pyramid.hint`)}
          fileName={fileName}
          empty={none ?? (data.pyramid.length === 0 ? t(`${K}.empty.ages`) : null)}
          table={{
            headers: [t(`${K}.col.age`), t(`${K}.gender.female`), t(`${K}.gender.male`), t(`${K}.gender.other`)],
            rows: data.pyramid.map((b) => [b.key, b.female, b.male, b.other]),
          }}
        >
          <Pyramid data={data} />
        </ChartCard>
        <ChartCard
          id="map"
          title={t(`${K}.states.title`)}
          hint={t(`${K}.states.hint`)}
          fileName={fileName}
          empty={noPlace}
          table={{
            headers: [t(`${K}.col.place`), t(`${K}.col.runners`)],
            rows: [
              ...data.states.map((s) => [s.name, s.count]),
              ...data.foreign.map((s) => [s.name, s.count]),
              ...(data.location_unidentified ? [[t(`${K}.states.unidentified`), data.location_unidentified]] : []),
            ],
          }}
        >
          <StateTiles data={data} />
        </ChartCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          id="states"
          title={t(`${K}.states.listTitle`)}
          fileName={fileName}
          empty={noPlace}
          table={{ headers: [t(`${K}.col.place`), t(`${K}.col.runners`)], rows: stateRows.map((r) => [r.label, r.value]) }}
        >
          <RankBars items={stateRows} whole={n} />
        </ChartCard>
        <ChartCard
          id="cities"
          title={t(`${K}.cities.title`)}
          fileName={fileName}
          empty={none ?? (data.cities.length === 0 ? t(`${K}.empty.location`) : null)}
          table={{ headers: [t(`${K}.col.city`), t(`${K}.col.runners`)], rows: data.cities.map((c) => [c.name, c.count]) }}
        >
          <RankBars items={data.cities.slice(0, 8).map((c) => ({ key: c.name, label: c.name, value: c.count }))} whole={n} />
        </ChartCard>
        <div className="grid gap-4 md:col-span-2 md:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
          <ChartCard
            id="local"
            title={t(`${K}.local.title`)}
            hint={t(`${K}.local.hint`)}
            fileName={fileName}
            empty={none ?? (data.local ? null : t(`${K}.empty.location`))}
            table={{ headers: [t(`${K}.col.origin`), t(`${K}.col.runners`)], rows: data.local ? [[t(`${K}.local.local`), data.local.local], [t(`${K}.local.visitors`), data.local.visitors]] : [] }}
          >
            {data.local ? (
              <SplitBar
                parts={[
                  { key: "local", label: t(`${K}.local.local`), value: data.local.local, color: chartColor(3) },
                  { key: "visitors", label: t(`${K}.local.visitors`), value: data.local.visitors, color: chartColor(1) },
                ]}
              />
            ) : null}
          </ChartCard>
          <ChartCard
            id="party"
            title={t(`${K}.party.title`)}
            hint={data.party.orders > 0 ? t(`${K}.party.hint`, { count: data.party.orders }) : undefined}
            fileName={fileName}
            empty={none}
            table={{ headers: [t(`${K}.col.purchase`), t(`${K}.col.runners`)], rows: (["solo", "pair", "group"] as const).map((k) => [t(`${K}.party.${k}`), data.party[k]]) }}
          >
            <SplitBar parts={(["solo", "pair", "group"] as const).map((k, i) => ({ key: k, label: t(`${K}.party.${k}`), value: data.party[k], color: chartColor([2, 4, 1][i]) }))} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}
