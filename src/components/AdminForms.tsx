"use client";

import { useActionState, useState } from "react";
import { changeEmailAction, createUserAction, resetPasswordAction, setUserAiAction, type AdminState } from "@/app/(app)/admin/users/actions";
import { AI_ACCESS_LABEL, AI_ACCESS_MODES, type AiAccessMode, type UserAiAccess } from "@/lib/ai-rules";
import { SubmitButton } from "./SubmitButton";
import { PasswordInput } from "./PasswordGenerator";

function Message({ state }: { state: AdminState }) {
  if (state.error) return <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{state.error}</p>;
  if (state.ok) return <p role="status" className="rounded-xl bg-success/10 px-3 py-2 text-sm font-semibold text-success">{state.ok}</p>;
  return null;
}

export function CreateUserForm() {
  const [state, action] = useActionState<AdminState, FormData>(createUserAction, {});
  return (
    <form action={action} key={state.ok ?? "form"} className="space-y-3">
      <div>
        <label className="label" htmlFor="name">Name</label>
        <input id="name" name="name" required className="field" autoComplete="off" defaultValue={state.values?.name} />
      </div>
      <div>
        <label className="label" htmlFor="email">Email (their login)</label>
        <input id="email" name="email" type="email" inputMode="email" required className="field" autoComplete="off" defaultValue={state.values?.email} />
      </div>
      <div>
        <label className="label" htmlFor="password">Temporary password</label>
        <PasswordInput />
        <p className="mt-1.5 text-xs text-muted">They&apos;ll be asked to choose their own at first sign-in.</p>
      </div>
      <Message state={state} />
      <SubmitButton pendingText="Creating…">Create account</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ userId }: { userId: number }) {
  const [state, action] = useActionState<AdminState, FormData>(resetPasswordAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <PasswordInput id={`pw-${userId}`} />
      <Message state={state} />
      <SubmitButton className="btn-soft w-full" pendingText="Resetting…">Reset password</SubmitButton>
    </form>
  );
}

export function ChangeEmailAdminForm({ userId, email }: { userId: number; email: string }) {
  const [state, action] = useActionState<AdminState, FormData>(changeEmailAction, {});
  return (
    <form action={action} key={state.ok ?? "form"} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <label className="label" htmlFor={`email-${userId}`}>Sign-in email</label>
      <input id={`email-${userId}`} name="email" type="email" inputMode="email" required autoComplete="off" className="field" defaultValue={email} />
      <Message state={state} />
      <SubmitButton className="btn-soft w-full" pendingText="Saving…">Change email</SubmitButton>
    </form>
  );
}

export function UserAiForm({ userId, access, summary, usedThisMonth }: { userId: number; access: UserAiAccess; summary: string; usedThisMonth: number }) {
  const [state, action] = useActionState<AdminState, FormData>(setUserAiAction, {});
  const [mode, setMode] = useState<AiAccessMode>(access.mode);
  return (
    <form action={action} className="space-y-2" data-user-ai>
      <input type="hidden" name="userId" value={userId} />
      <label className="label" htmlFor={`ai-${userId}`}>AI photo fill</label>
      <p className="text-xs text-muted">{summary} · used {usedThisMonth} this month</p>
      <select id={`ai-${userId}`} name="aiMode" value={mode} onChange={(e) => setMode(e.target.value as AiAccessMode)} className="field">
        {AI_ACCESS_MODES.map((m) => <option key={m} value={m}>{AI_ACCESS_LABEL[m]}</option>)}
      </select>
      {mode === "custom" && (
        <div>
          <label className="label" htmlFor={`ai-limit-${userId}`}>Suggestions a month</label>
          <input id={`ai-limit-${userId}`} name="aiLimit" type="number" inputMode="numeric" min={1} max={100000} defaultValue={access.limit ?? ""} required className="field" />
        </div>
      )}
      <Message state={state} />
      <SubmitButton className="btn-soft w-full" pendingText="Saving…">Save AI setting</SubmitButton>
    </form>
  );
}
