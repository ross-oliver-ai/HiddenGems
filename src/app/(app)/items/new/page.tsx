import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { categories, shops } from "@/db/schema";
import { requireWritableUser } from "@/lib/auth";
import { todayLondon } from "@/lib/format";
import { lastShopName } from "@/lib/queries";
import { AddItemWizard } from "@/components/AddItemWizard";
import { aiAllowance } from "@/lib/ai-service";

export default async function NewItemPage() {
  const user = await requireWritableUser();
  const [shopRows, catRows, last, allowance] = await Promise.all([
    db.select({ name: shops.name }).from(shops).where(and(eq(shops.userId, user.id), eq(shops.archived, false))).orderBy(asc(shops.name)),
    db.select({ id: categories.id, name: categories.name }).from(categories).where(and(eq(categories.userId, user.id), eq(categories.archived, false))).orderBy(asc(categories.name)),
    lastShopName(user.id),
    aiAllowance(user.id),
  ]);
  return (
    <AddItemWizard
      categories={catRows}
      shops={shopRows.map((s) => s.name)}
      lastShop={last}
      today={todayLondon()}
      ai={!allowance.offered ? "off" : allowance.usedUp ? "used-up" : "on"}
    />
  );
}
