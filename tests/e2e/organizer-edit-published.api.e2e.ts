/**
 * Organizer edits on a PUBLISHED event. The edit form echoes status "published"; that is a
 * plain save, not a publish request. Gated per organizer by super admins
 * (organizers.can_edit_published_events): off → 403 organizer_published_edit_locked,
 * on → saved and the event stays published (never taken offline).
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import { loadState } from "./support/state";

const state = loadState();
const staff = { Authorization: `Bearer ${state.tokens.organizer}`, "X-Auth-Realm": "staff" };
const url = `/api/organizer/events/${state.eventId}`;

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "API checks run once");
});
test.afterAll(async () => {
  await queryRows(
    "UPDATE organizers o JOIN events e ON e.organizer_id = o.id SET o.can_edit_published_events = 0 WHERE e.id = ?",
    [state.eventId],
  );
  await closeDb();
});

async function currentBody(request: APIRequestContext) {
  const res = await request.get(url, { headers: staff });
  expect(res.status()).toBe(200);
  const { event } = await res.json();
  return event as Record<string, unknown>;
}
const setFlag = (on: boolean) =>
  queryRows(
    "UPDATE organizers o JOIN events e ON e.organizer_id = o.id SET o.can_edit_published_events = ? WHERE e.id = ?",
    [on ? 1 : 0, state.eventId],
  );
const status = async () =>
  String((await queryRows("SELECT status FROM events WHERE id = ?", [state.eventId]))[0].status);

test("permission off: saving a published event is refused with a clear code, event stays published", async ({ request }) => {
  await setFlag(false);
  const body = await currentBody(request);
  const res = await request.patch(url, { headers: staff, data: { ...body, status: "published" } });
  expect(res.status()).toBe(403);
  expect((await res.json()).code).toBe("organizer_published_edit_locked");
  expect(await status()).toBe("published");
});

test("permission on: the save goes through (time change) and the event stays published", async ({ request }) => {
  await setFlag(true);
  const body = await currentBody(request);
  const short = `Editado en vivo ${state.runId}`;
  const res = await request.patch(url, {
    headers: staff,
    data: { ...body, status: "published", short_description: short },
  });
  expect(res.status(), await res.text()).toBe(200);
  expect(await status()).toBe("published");
  const [row] = await queryRows("SELECT short_description FROM events WHERE id = ?", [state.eventId]);
  expect(row.short_description).toBe(short);
});
