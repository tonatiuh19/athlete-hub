import type { Pool, RowDataPacket } from "mysql2/promise";
import type { EventMyRegistration } from "../shared/api.js";

/** The signed-in athlete's confirmed registration for an event (detail pages hide re-buying). */
export async function fetchMyConfirmedRegistration(
  pool: Pool,
  eventId: number,
  athleteId: number,
): Promise<EventMyRegistration | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT r.public_uuid, r.status, r.registration_number, r.event_category_id,
            ec.name AS category_name
     FROM registrations r
     JOIN event_categories ec ON ec.id = r.event_category_id
     WHERE r.event_id = ? AND r.athlete_id = ? AND r.status = 'confirmed'
       AND r.deleted_at IS NULL
     LIMIT 1`,
    [eventId, athleteId],
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    status: "confirmed",
    registrationPublicUuid: row.public_uuid,
    registrationNumber: row.registration_number,
    categoryId: row.event_category_id,
    categoryName: row.category_name,
  };
}
