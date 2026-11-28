"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { seedUserDefaults } from "@/lib/defaults";
import { DAY_MS, trialDays, trialEnd } from "@/lib/billing";
import { applyEmailChange } from "@/lib/emailChange";
import { parseAiAccess } from "@/lib/ai-rules";

export type AdminState = { error?: string; ok?: string; values?: { name: string; email: string } };

const createSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email.")),
  password: z.string().min(10, "Temporary password must be at least 10 characters."),
});

export async function createUserAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  await requireAdmin();
  const values = { name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") };
  const parsed = createSchema.safeParse({ ...values, password: formData.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.data.email));
  if (existing) return { error: "An account with that email already exists.", values };

  const [created] = await db
    .insert(users)
    .values({
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash: await hashPassword(parsed.data.password),
      role: "seller",
      mustChangePassword: true,
      emailVerifiedAt: new Date(), // the admin vouches for accounts they create
      trialEndsAt: new Date(Date.now() + trialDays() * DAY_MS),
    })
    .returning({ id: users.id });
  await seedUserDefaults(created.id);

  revalidatePath("/admin/users");
  return { ok: `Account created for ${parsed.data.name}. Give them the temporary password.` };
}

export async function resetPasswordAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const id = Number(formData.get("userId"));
  const password = String(formData.get("password") ?? "");
  if (password.length < 10) return { error: "Temporary password must be at least 10 characters." };
  if (!Number.isInteger(id)) return { error: "Unknown user." };
  if (id === admin.id) return { error: "Change your own password from Settings." };

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(password), mustChangePassword: true })
    .where(eq(users.id, id));
  revalidatePath("/admin/users");
  return { ok: "Password reset. They'll be asked to choose a new one at next login." };
}

export async function toggleDisabledAction(formData: FormData) {
  const admin = await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id) || id === admin.id) return;
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) return;
  await db.update(users).set({ disabled: !target.disabled }).where(eq(users.id, id));
  revalidatePath("/admin/users");
}

/** Free forever (or back to a normal account). */
export async function toggleExemptAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id)) return;
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) return;
  await db.update(users).set({ billingExempt: !target.billingExempt }).where(eq(users.id, id));
  revalidatePath("/admin/users");
}

/** Gives someone 14 more days of trial (from today if their trial has already ended). */
export async function extendTrialAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id)) return;
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) return;
  const from = Math.max(Date.now(), trialEnd(target).getTime());
  await db
    .update(users)
    .set({ trialEndsAt: new Date(from + 14 * DAY_MS), trialReminder7SentAt: null, trialReminder1SentAt: null })
    .where(eq(users.id, id));
  revalidatePath("/admin/users");
}

/** Ends someone's free trial straight away (they become read-only unless they subscribe). */
export async function endTrialNowAction(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id)) return;
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) return;
  await db.update(users).set({ trialEndsAt: new Date(Date.now() - 60 * 1000) }).where(eq(users.id, id));
  revalidatePath("/admin/users");
}

/** Changes someone's sign-in email straight away (the admin vouches for the new address, so no confirmation link). */
export async function changeEmailAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id)) return { error: "Unknown user." };
  if (id === admin.id) return { error: "Change your own email from Settings." };
  const parsed = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email.")).safeParse(formData.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const [target] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!target) return { error: "Unknown user." };
  if (target.email === parsed.data) return { error: "That's already their email." };

  const result = await applyEmailChange(id, parsed.data);
  if (!result.ok) return { error: result.reason === "taken" ? "An account with that email already exists." : "Unknown user." };
  revalidatePath("/admin/users");
  return { ok: `Email changed to ${parsed.data}. They sign in with it from now on.` };
}

/** Sets one person's AI photo-fill allowance: the default, their own limit, unlimited, or none. Takes effect on their next photo. */
export async function setUserAiAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  await requireAdmin();
  const id = Number(formData.get("userId"));
  if (!Number.isInteger(id)) return { error: "Unknown user." };
  const parsed = parseAiAccess(formData.get("aiMode"), formData.get("aiLimit"));
  if (!parsed.ok) return { error: parsed.error };

  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, id));
  if (!target) return { error: "Unknown user." };
  await db.update(users).set({ aiAccess: parsed.access.mode, aiLimit: parsed.access.limit }).where(eq(users.id, id));
  revalidatePath("/admin/users");
  revalidatePath("/items/new");
  return { ok: "Saved. It applies from their next photo." };
}
