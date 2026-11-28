/** Pure helpers for the Add item wizard (no browser, no database), so they can be tested on their own. */

/** The one-tap prices on the price step. */
export const QUICK_PRICES = [1, 2, 3, 5, 8, 10];

/** One tap on the price keypad: a digit, ".", or "del". Keeps at most 2 decimals and 6 characters, and never starts with a stray 0. */
export function pressKey(price: string, key: string): string {
  if (key === "del") return price.slice(0, -1);
  if (key === ".") return price.includes(".") ? price : (price === "" ? "0" : price) + ".";
  if (!/^\d$/.test(key)) return price;
  if (price.includes(".") && price.length - price.indexOf(".") > 2) return price;
  if (price.length >= 6) return price;
  return (price === "0" ? "" : price) + key;
}

/** What to show for an amount being typed: "£2.50", with "£0.00" while nothing is typed. */
export function priceLabel(price: string): string {
  const n = parseFloat(price);
  return `£${price === "" || Number.isNaN(n) ? "0.00" : n.toFixed(2)}`;
}

/** The date before a YYYY-MM-DD one. */
export function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "Today", "Yesterday" or a short date, for the Date bought row. */
export function dateLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === dayBefore(today)) return "Yesterday";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * What "Save and add next" does on the price step of the AI route.
 * - wait: the item photo is still uploading, so there is nothing to save yet.
 * - later: the AI is still reading, so save now and let it finish afterwards (no name needed).
 * - now: the AI has finished and there is a name, so save as it stands.
 * - review: the AI has finished but there is no name, so the person needs to see the review screen and add one.
 */
export function priceStepSave(s: { uploading: boolean; working: boolean; hasPhoto: boolean; name: string }): "wait" | "later" | "now" | "review" {
  if (s.uploading) return "wait";
  if (s.working && s.hasPhoto) return "later";
  if (s.name.trim()) return "now";
  return "review";
}
