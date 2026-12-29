import { createAction, type Dispatch } from "@reduxjs/toolkit";

/** Which wizard is paying: one runner or a group order. */
export type StageClosedScope = "single" | "group";

/** Closed category id → category on sale now for the same distance (null = none). */
export type StageReplacements = Record<number, number | null>;

/** The server (or the wizard's own clock) says the price stage being paid has closed. */
export const stageClosed = createAction<{
  scope: StageClosedScope;
  replacements: StageReplacements;
}>("checkout/stageClosed");

/** Dispatches `stageClosed` when an API error means that; true when it did. */
export function reportStageClosed(
  dispatch: Dispatch,
  scope: StageClosedScope,
  error: unknown,
): boolean {
  const data = (error as { response?: { data?: { stageReplacements?: StageReplacements } } })
    ?.response?.data;
  if (!data?.stageReplacements) return false;
  dispatch(stageClosed({ scope, replacements: data.stageReplacements }));
  return true;
}

/** Old → new price of one ticket after its stage closed. */
export interface StageChangeRow {
  key: string;
  distance: string;
  fromStage: string;
  toStage: string;
  fromCents: number;
  toCents: number;
}

export interface StageChange {
  rows: StageChangeRow[];
  accepted: boolean;
}
