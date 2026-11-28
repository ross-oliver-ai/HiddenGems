import { db } from "@/db";
import { items } from "@/db/schema";
import { parseMoney, todayLondon } from "@/lib/format";
import { CONDITIONS } from "@/lib/items";
import { blobPhotoUrl } from "@/lib/photo-url";
import { UNTITLED_NAME } from "@/lib/ai-rules";
import { date, shopIdFor, str } from "@/lib/item-input";

export type NewItemResult =
  | { ok: false; error: string }
  | {
      ok: true;
      id: number;
      /** The AI will fill in the details after saving (the person saved while it was still reading). */
      finishWithAi: boolean;
      /** Marked "Check details": the AI filled something in that the person hasn't looked at. */
      flagged: boolean;
    };

/**
 * Saves a new item from the Add item wizard. `aiOn` says whether the AI is available to this person right now.
 *
 * - `aiPending=1` with a photo: saved straight away, even with no name ("Untitled item"), and the server finishes it afterwards.
 * - `aiUnreviewed=1`: the AI had already filled things in but the person saved without looking: kept, and flagged "Check details".
 */
export async function saveNewItem(userId: number, formData: FormData, aiOn: boolean): Promise<NewItemResult> {
  const typedName = str(formData.get("name"), 120);
  const buyPrice = parseMoney(formData.get("buyPrice"));
  const boughtAt = date(formData.get("boughtAt"));
  const photoUrl = blobPhotoUrl(formData.get("photoUrl"));

  const finishWithAi = formData.get("aiPending") === "1" && photoUrl !== null && aiOn;
  const flagged = finishWithAi || (formData.get("aiUnreviewed") === "1" && aiOn);
  const name = typedName ?? (finishWithAi ? UNTITLED_NAME : null);
  if (!name) return { ok: false, error: "Give the item a name." };
  if (buyPrice === null) return { ok: false, error: "Enter what you paid (0 if it was free)." };
  if (!boughtAt) return { ok: false, error: "Choose the date you bought it." };
  if (boughtAt > todayLondon()) return { ok: false, error: "The buy date can't be in the future." };

  const condition = str(formData.get("condition"));
  const [created] = await db
    .insert(items)
    .values({
      userId,
      name,
      buyPrice,
      boughtAt,
      shopId: await shopIdFor(userId, str(formData.get("shop"), 60)),
      categoryId: Number(formData.get("categoryId")) || null,
      brand: str(formData.get("brand"), 60),
      size: str(formData.get("size"), 30),
      condition: condition && CONDITIONS.includes(condition) ? condition : null,
      notes: str(formData.get("notes"), 500),
      photoUrl,
      aiCheck: flagged,
      status: "bought",
    })
    .returning({ id: items.id });
  return { ok: true, id: created.id, finishWithAi, flagged };
}
