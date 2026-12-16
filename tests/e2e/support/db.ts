/** Read-only DB checks for specs (same .env pool settings as seed/teardown: UTC). */
import "dotenv/config";
import mysql, { type RowDataPacket } from "mysql2/promise";

let pool: mysql.Pool | null = null;

function db(): mysql.Pool {
  pool ??= mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: { rejectUnauthorized: true },
    connectionLimit: 1,
    timezone: "+00:00",
  });
  return pool;
}

export async function queryRows<T extends RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db().query<T[]>(sql, params);
  return rows;
}

/** Category window as stored (UTC digits), e.g. "2026-12-21 05:00:00". */
export async function storedCategoryWindow(categoryId: number) {
  const rows = await queryRows<RowDataPacket>(
    `SELECT name,
            DATE_FORMAT(registration_opens_at, '%Y-%m-%d %H:%i:%s') AS opens,
            DATE_FORMAT(registration_closes_at, '%Y-%m-%d %H:%i:%s') AS closes
       FROM event_categories WHERE id = ?`,
    [categoryId],
  );
  return rows[0] as { name: string; opens: string | null; closes: string | null } | undefined;
}

export async function closeDb() {
  await pool?.end();
  pool = null;
}
