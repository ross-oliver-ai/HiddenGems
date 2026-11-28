import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { shops } from "@/db/schema";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A trimmed, length-limited text field, or null when it's empty. */
export const str = (v: FormDataEntryValue | null, max = 200) => {
  const s = String(v ?? "").trim().slice(0, max);
  return s || null;
};

/** A YYYY-MM-DD date that really exists, or null. */
export const date = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};

/** The id of this person's place with that name (case-insensitive), un-hiding it if needed, or a new one. */
export async function shopIdFor(userId: number, name: string | null): Promise<number | null> {
  if (!name) return null;
  const [found] = await db
    .select({ id: shops.id, archived: shops.archived })
    .from(shops)
    .where(and(eq(shops.userId, userId), sql`lower(${shops.name}) = lower(${name})`))
    .limit(1);
  if (found) {
    if (found.archived) await db.update(shops).set({ archived: false }).where(eq(shops.id, found.id));
    return found.id;
  }
  const [created] = await db.insert(shops).values({ userId: userId, name }).returning({ id: shops.id });
  return created.id;
}
