import { describe, expect, it } from "vitest";
import {
  categoryDistanceKey,
  categoryDistanceLabel,
  categoryStageLabel,
  distinctDistanceCount,
} from "@shared/priceTiers";

describe("distance helpers", () => {
  it("label/stage from price_group or the '<group> · <stage>' name", () => {
    expect(categoryDistanceLabel({ name: "21K · Preventa", price_group: "21K" })).toBe("21K");
    expect(categoryStageLabel({ name: "21K · Preventa", price_group: "21K" })).toBe("Preventa");
    expect(categoryDistanceLabel({ name: "6K · Regular", price_group: null })).toBe("6K");
    expect(categoryStageLabel({ name: "6K · Regular", price_group: null })).toBe("Regular");
  });

  it("plain categories keep their name and have no stage", () => {
    expect(categoryDistanceLabel({ name: "Kids", price_group: null })).toBe("Kids");
    expect(categoryStageLabel({ name: "Kids", price_group: null })).toBeNull();
  });

  it("distance keys are case/space-insensitive", () => {
    expect(categoryDistanceKey({ name: "21k · Regular", price_group: null })).toBe(
      categoryDistanceKey({ name: "21K  · Preventa", price_group: " 21K " }),
    );
  });

  it("counts real distances: Raíces del Sol shape = 3", () => {
    const stages = ["Preventa", "Regular", "Extemporánea"];
    const cats = ["6K", "12K", "21K"].flatMap((d) =>
      stages.map((s) => ({ name: `${d} · ${s}`, price_group: d })),
    );
    expect(distinctDistanceCount(cats)).toBe(3);
    expect(distinctDistanceCount([])).toBe(0);
  });
});
