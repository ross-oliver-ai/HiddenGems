import { DEFAULT_AI_MODEL, microUsdToPounds, type AiModelId } from "@/lib/ai-pricing";

/** The admin's global switches for "Suggest details from photo". Off by default. */
export type AiSettings = {
  enabled: boolean;
  model: AiModelId;
  /** How many photo suggestions one account may use in a calendar month. */
  monthlyLimitPerUser: number;
  /** Stop for everyone once the estimated spend this month reaches this many pounds. */
  monthlyBudgetPounds: number;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: false,
  model: DEFAULT_AI_MODEL,
  monthlyLimitPerUser: 200,
  monthlyBudgetPounds: 10,
};

/**
 * One person's AI allowance, set by the admin on their account.
 * "default" follows the global monthly limit; "custom" uses its own number; "unlimited" has no per-person limit (the overall
 * spend ceiling still applies); "none" switches AI off for that person only.
 */
export const AI_ACCESS_MODES = ["default", "custom", "unlimited", "none"] as const;
export type AiAccessMode = (typeof AI_ACCESS_MODES)[number];
export type UserAiAccess = { mode: AiAccessMode; limit: number | null };
export const DEFAULT_USER_AI_ACCESS: UserAiAccess = { mode: "default", limit: null };

export const AI_ACCESS_LABEL: Record<AiAccessMode, string> = {
  default: "Default",
  custom: "Custom limit",
  unlimited: "Unlimited",
  none: "No AI",
};

export const isAiAccessMode = (v: unknown): v is AiAccessMode => typeof v === "string" && (AI_ACCESS_MODES as readonly string[]).includes(v);

/** How many suggestions this person may use a month: a number, or null for no per-person limit. Zero means none at all. */
export function effectiveAiLimit(access: UserAiAccess, settings: AiSettings): number | null {
  if (access.mode === "none") return 0;
  if (access.mode === "unlimited") return null;
  if (access.mode === "custom" && access.limit !== null) return access.limit;
  return settings.monthlyLimitPerUser;
}

/** A short plain-English line for the admin, like "Default (200 a month)". */
export function describeAiAccess(access: UserAiAccess, settings: AiSettings): string {
  if (access.mode === "none") return "No AI";
  if (access.mode === "unlimited") return "Unlimited";
  const n = effectiveAiLimit(access, settings);
  return `${access.mode === "custom" ? "Custom" : "Default"} (${n} a month)`;
}

/** Reads the admin's form (a mode, and a number when the mode is "custom") into a stored allowance, or says what's wrong. */
export function parseAiAccess(modeRaw: unknown, limitRaw: unknown): { ok: true; access: UserAiAccess } | { ok: false; error: string } {
  if (!isAiAccessMode(modeRaw)) return { ok: false, error: "Pick one of the options." };
  if (modeRaw !== "custom") return { ok: true, access: { mode: modeRaw, limit: null } };
  const n = Number(limitRaw);
  if (limitRaw === "" || limitRaw === null || limitRaw === undefined || !Number.isInteger(n)) return { ok: false, error: "The limit must be a whole number." };
  if (n < 1) return { ok: false, error: "The limit must be at least 1. Choose No AI to switch it off." };
  if (n > 100000) return { ok: false, error: "The limit can't be more than 100,000. Choose Unlimited instead." };
  return { ok: true, access: { mode: "custom", limit: n } };
}

export type AiDecision =
  | { ok: true }
  | { ok: false; reason: "off" | "no_key" | "user_off" | "user_limit" | "budget"; message: string };

const UNAVAILABLE = "Photo suggestions aren't available right now. You can still fill the details in yourself.";

/** Should this request be allowed to go to the AI? Pure, so every rule can be tested without a database or the AI. */
export function decideAi(input: {
  settings: AiSettings;
  keyPresent: boolean;
  userUsesThisMonth: number;
  spentMicroUsdThisMonth: number;
  /** This person's own allowance. Left out, they follow the default. */
  userAccess?: UserAiAccess;
}): AiDecision {
  const { settings, keyPresent, userUsesThisMonth, spentMicroUsdThisMonth } = input;
  const userLimit = effectiveAiLimit(input.userAccess ?? DEFAULT_USER_AI_ACCESS, settings);
  if (!settings.enabled) return { ok: false, reason: "off", message: UNAVAILABLE };
  if (!keyPresent) return { ok: false, reason: "no_key", message: UNAVAILABLE };
  if (userLimit === 0) return { ok: false, reason: "user_off", message: UNAVAILABLE };
  if (microUsdToPounds(spentMicroUsdThisMonth) >= settings.monthlyBudgetPounds) return { ok: false, reason: "budget", message: UNAVAILABLE };
  if (userLimit !== null && userUsesThisMonth >= userLimit) {
    return { ok: false, reason: "user_limit", message: "You've used all of this month's photo suggestions. They come back on the 1st. You can still fill the details in yourself." };
  }
  return { ok: true };
}

/** The first moment of this calendar month, by the UK date (within an hour of UK midnight, which is plenty for a monthly limit). */
export function monthStart(todayLondon: string): Date {
  return new Date(`${todayLondon.slice(0, 7)}-01T00:00:00Z`);
}

export type Suggestion = {
  name: string | null;
  brand: string | null;
  size: string | null;
  categoryId: number | null;
  condition: string | null;
};

export class SuggestionParseError extends Error {}

function clean(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  if (!s || /^(null|none|unknown|n\/a)$/i.test(s)) return null;
  return s.slice(0, max);
}

/** Turns the AI's reply into safe form values. Anything it can't back up becomes null; a category or condition must match the lists we gave it. */
export function parseSuggestion(
  text: string,
  lists: { categories: { id: number; name: string }[]; conditions: string[] },
): Suggestion {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new SuggestionParseError("No details in the reply.");
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new SuggestionParseError("The reply wasn't valid JSON.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SuggestionParseError("The reply wasn't an object.");
  const o = raw as Record<string, unknown>;
  const category = clean(o.category, 60)?.toLowerCase();
  const condition = clean(o.condition, 30)?.toLowerCase();
  return {
    name: clean(o.name, 120),
    brand: clean(o.brand, 60),
    size: clean(o.size, 30),
    categoryId: category ? (lists.categories.find((c) => c.name.toLowerCase() === category)?.id ?? null) : null,
    condition: condition ? (lists.conditions.find((c) => c.toLowerCase() === condition) ?? null) : null,
  };
}

export function buildPrompt(lists: { categories: string[]; conditions: string[]; hasTag: boolean }): string {
  const cats = lists.categories.length ? lists.categories.map((c) => `"${c}"`).join(", ") : "(none)";
  const conds = lists.conditions.map((c) => `"${c}"`).join(", ");
  return [
    "You help a UK charity-shop and car-boot reseller log an item they have just bought.",
    lists.hasTag ? "The first image is the item. The second image is its tag or label." : "The image is the item.",
    "Reply with ONLY a JSON object and no other text, with exactly these keys: name, brand, size, category, condition.",
    '- name: a short plain title of 2 to 6 words, colour first, then the brand only if you can read it, then what it is. Example: "Navy Barbour wax jacket".',
    "- brand: only if you can read it on a label, tag or logo. Never guess a brand from the style. Otherwise null.",
    '- size: only if it is printed on a tag you can read. If the tag shows several sizes (for example IT 44 / UK 10 / EU 40), give the UK size on its own, like "UK 10". If there is no UK size, copy what is printed, like "44 / 10 USA". Otherwise null.',
    `- category: exactly one of ${cats}, or null if none fits.`,
    `- condition: exactly one of ${conds}, judged only from what you can see (use "New with tags" only if tags are attached), or null if you can't tell.`,
    "Use null for anything you are not sure about. Do not add commentary.",
  ].join("\n");
}

/** The name an item gets when it is saved before the AI has read the photo. The AI replaces it if it is still there. */
export const UNTITLED_NAME = "Untitled item";
