import type { EventWaiverPublic, WaiverSignatureInput } from "@shared/api";

/**
 * True when every waiver shown has a stored signature for its current
 * version — lets the waiver step re-open already ticked after "Atrás".
 * A new organizer version (or a new waiver) requires accepting again.
 */
export function waiverAcceptanceCoversAll(
  waivers: Pick<EventWaiverPublic, "id" | "version">[],
  signatures: WaiverSignatureInput[] | null | undefined,
): boolean {
  if (!signatures?.length || waivers.length === 0) return false;
  return waivers.every((w) =>
    signatures.some(
      (s) => s.waiverId === w.id && Number(s.waiverVersion) === Number(w.version),
    ),
  );
}
