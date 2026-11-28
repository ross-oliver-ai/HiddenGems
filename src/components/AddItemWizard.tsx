"use client";

/* eslint-disable @next/next/no-img-element -- previews of photos that are still in memory, or small thumbnails from Blob */

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createItemWizardAction } from "@/app/(app)/items/actions";
import { useAiSuggest } from "./AiSuggest";
import { ChoiceButton, PriceEntry, Row, Sheet, useBlobPreview } from "./WizardParts";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { CONDITIONS } from "@/lib/items";
import type { Suggestion } from "@/lib/ai-rules";
import { dateLabel, dayBefore, priceLabel, priceStepSave } from "@/lib/wizard";

type Cat = { id: number; name: string };
type Fields = { name: string; brand: string; size: string; categoryId: string; condition: string; notes: string };
const EMPTY: Fields = { name: "", brand: "", size: "", categoryId: "", condition: "", notes: "" };
type Screen = "photo" | "tag" | "price" | "reading" | "review" | "m-name" | "m-where" | "m-review";
type Edit = "name" | "brand" | "size" | "notes" | "category" | "condition" | "where" | "bought" | "paid" | "photo";

/**
 * The step-by-step Add item screen. Camera first (the AI reads the photos by itself), or "Add Manually" for one question at a time.
 * `ai`: "on" = the AI route is available, "used-up" = they have used this month's suggestions, "off" = no AI for them (so it opens on the manual route).
 */
export function AddItemWizard({ categories, shops, lastShop, today, ai }: { categories: Cat[]; shops: string[]; lastShop: string; today: string; ai: "on" | "off" | "used-up" }) {
  const router = useRouter();
  const aiOn = ai === "on";
  const [path, setPath] = useState<"ai" | "manual">(aiOn ? "ai" : "manual");
  const [screen, setScreen] = useState<Screen>(aiOn ? "photo" : "m-name");

  // The item being added
  const [fields, setFields] = useState<Fields>(EMPTY);
  const fieldsRef = useRef<Fields>(EMPTY);
  const [price, setPrice] = useState("");
  const [shop, setShop] = useState(lastShop);
  const [bought, setBought] = useState(today);
  const [photoUrl, setPhotoUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [tagBlob, setTagBlob] = useState<Blob | null>(null);
  const aiPut = useRef<Partial<Record<keyof Fields, string>>>({}); // what the AI last put in each box, so a later run can improve it unless the person changed it
  const aiFilled = useRef(false);
  const uploadRun = useRef(0);

  // The session
  const [count, setCount] = useState(0);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [banner, setBanner] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [more, setMore] = useState(false);
  const [newShop, setNewShop] = useState("");
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const itemInput = useRef<HTMLInputElement>(null);
  const tagInput = useRef<HTMLInputElement>(null);

  const setField = (k: keyof Fields, v: string) => {
    fieldsRef.current = { ...fieldsRef.current, [k]: v };
    setFields(fieldsRef.current);
  };

  /** Puts the AI's answers in boxes that are empty, or that still hold what the AI itself put there. Returns what it filled. */
  function applySuggestion(s: Suggestion): string[] {
    const filled: string[] = [];
    const put = (field: keyof Fields, label: string, value: string | null) => {
      if (!value) return;
      const cur = fieldsRef.current[field];
      if ((cur && cur !== aiPut.current[field]) || cur === value) return;
      setField(field, value);
      aiPut.current[field] = value;
      filled.push(label);
    };
    put("name", "name", s.name);
    put("brand", "brand", s.brand);
    put("size", "size", s.size);
    put("categoryId", "category", s.categoryId !== null && categories.some((c) => c.id === s.categoryId) ? String(s.categoryId) : null);
    put("condition", "condition", s.condition && CONDITIONS.includes(s.condition) ? s.condition : null);
    if (filled.length) aiFilled.current = true;
    return filled;
  }

  const { working, note } = useAiSuggest({ enabled: aiOn && path === "ai", photo: photoBlob, tag: tagBlob, onApply: applySuggestion });
  const photoPreview = useBlobPreview(photoBlob);

  /** Forget the item just saved and start the next one (the place and date carry over). */
  function resetItem() {
    fieldsRef.current = EMPTY;
    setFields(EMPTY);
    aiPut.current = {};
    aiFilled.current = false;
    uploadRun.current++;
    setPrice("");
    setPhotoUrl("");
    setUploading(false);
    setPhotoBlob(null);
    setTagBlob(null);
    setEdit(null);
    setMore(false);
    setError("");
    setSaveError("");
  }

  async function uploadPhoto(small: Blob) {
    const mine = ++uploadRun.current;
    setUploading(true);
    setPhotoUrl("");
    try {
      const body = new FormData();
      body.append("file", new File([small], "photo.jpg", { type: "image/jpeg" }));
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Upload failed.");
      if (mine === uploadRun.current) setPhotoUrl(json.url);
    } catch (e) {
      if (mine !== uploadRun.current) return;
      setPhotoBlob(null);
      setError(e instanceof Error && e.message ? e.message : "Couldn't add that photo.");
      setScreen((s) => (s === "tag" || s === "price" ? "photo" : s));
    } finally {
      if (mine === uploadRun.current) setUploading(false);
    }
  }

  async function onItemFile(file: File | undefined) {
    if (itemInput.current) itemInput.current.value = "";
    if (!file) return;
    setError("");
    let small: Blob;
    try {
      small = await shrinkPhoto(file);
    } catch {
      setError("Couldn't read that photo. Try a different one (JPEG or PNG).");
      return;
    }
    if (path === "ai") {
      setPhotoBlob(small); // the AI starts reading it straight away, while it uploads
      setScreen("tag");
    }
    void uploadPhoto(small);
  }

  async function onTagFile(file: File | undefined) {
    if (tagInput.current) tagInput.current.value = "";
    if (!file) return;
    setError("");
    try {
      setTagBlob(await shrinkPhoto(file, 1280));
      setScreen("price");
    } catch {
      setError("Couldn't read that photo. Try a different one.");
    }
  }

  async function save(kind: "next" | "done", reviewed: boolean) {
    if (saving || leaving) return;
    setSaveError("");
    const f = fieldsRef.current;
    const fd = new FormData();
    fd.set("name", f.name);
    fd.set("buyPrice", price);
    fd.set("boughtAt", bought);
    fd.set("shop", shop);
    fd.set("categoryId", f.categoryId);
    fd.set("condition", f.condition);
    fd.set("brand", f.brand);
    fd.set("size", f.size);
    fd.set("notes", f.notes);
    fd.set("photoUrl", photoUrl);
    const later = path === "ai" && !reviewed && working && photoUrl !== "";
    if (later) {
      fd.set("aiPending", "1");
      if (tagBlob) fd.set("aiTag", new File([tagBlob], "tag.jpg", { type: "image/jpeg" }));
    } else if (path === "ai" && !reviewed && aiFilled.current) {
      fd.set("aiUnreviewed", "1");
    }
    setSaving(true);
    try {
      const res = await createItemWizardAction(fd);
      if (!res.ok) {
        setSaveError(res.error);
        return;
      }
      if (kind === "done") {
        setLeaving(true);
        router.push(`/items/${res.id}`);
        return;
      }
      const n = count + 1;
      setCount(n);
      if (res.flagged) setFlaggedCount((c) => c + 1);
      setBanner(res.flagged ? `Saved. It's in Check details for you to look over. ${n} added.` : `Saved. ${n} added so far.`);
      resetItem();
      setScreen(path === "ai" ? "photo" : "m-name");
    } catch {
      setSaveError("Couldn't save just now. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || leaving;
  const view: Screen = screen === "reading" && !working ? "review" : screen;
  const catName = categories.find((c) => String(c.id) === fields.categoryId)?.name ?? "";
  const aiSteps: Partial<Record<Screen, number>> = { photo: 1, tag: 2, price: 3, reading: 3, review: 4 };
  const manualSteps: Partial<Record<Screen, number>> = { "m-name": 1, price: 2, "m-where": 3, "m-review": 4 };
  const step = (path === "ai" ? aiSteps : manualSteps)[view];
  const leave = () => router.push(flaggedCount > 0 ? "/items?f=check" : count > 0 ? "/items" : "/items");

  function back() {
    const to: Partial<Record<Screen, () => void>> = {
      photo: leave,
      tag: () => setScreen("photo"),
      price: () => setScreen(path === "ai" ? "tag" : "m-name"),
      review: () => setScreen("price"),
      "m-name": () => (aiOn ? (setPath("ai"), setScreen("photo")) : leave()),
      "m-where": () => setScreen("price"),
      "m-review": () => setScreen("m-where"),
    };
    (to[view] ?? leave)();
  }

  function startManual() {
    resetItem();
    setPath("manual");
    setScreen("m-name");
  }
  function startCamera() {
    resetItem();
    setPath("ai");
    setScreen("photo");
  }

  function onPriceNext() {
    if (path === "ai") return; // the AI route has its own two buttons
    setScreen("m-where");
  }

  function saveFromPrice() {
    const plan = priceStepSave({ uploading, working, hasPhoto: photoUrl !== "" || photoBlob !== null, name: fields.name });
    if (plan === "wait") return;
    if (plan === "review") {
      setScreen("review");
      setSaveError("");
      return;
    }
    void save("next", false);
  }

  const errorLine = (text: string) => text && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{text}</p>;
  const noPrice = price === "";
  const shopNames = shops.slice();
  if (shop && !shopNames.some((s) => s.toLowerCase() === shop.toLowerCase())) shopNames.push(shop);

  const accordion = (rows: { label: string; value: string; empty: boolean; open: () => void }[]) => (
    <div className="card p-0 px-4" data-wizard-more>
      <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="flex min-h-14 w-full items-center justify-between text-left">
        <span className="text-lg font-extrabold">Additional details</span>
        <span className="flex items-center gap-2 text-sm font-bold text-muted">Optional <span aria-hidden className={`text-lg transition-transform ${more ? "-rotate-90" : "rotate-90"}`}>›</span></span>
      </button>
      {more && <div>{rows.map((r) => <Row key={r.label} label={r.label} value={r.value} empty={r.empty} onClick={r.open} />)}</div>}
    </div>
  );
  const row = (key: Edit, label: string, value: string, emptyText = "Add") => ({ label, value: value || emptyText, empty: !value, open: () => setEdit(key) });

  const saveButtons = (
    <div className="space-y-2">
      {errorLine(saveError)}
      <button type="button" disabled={busy || uploading} onClick={() => void save("next", true)} className="btn min-h-14 w-full text-lg" data-save="next">
        {saving ? "Saving…" : uploading ? "Uploading photo…" : "Save and add next"}
      </button>
      <button type="button" disabled={busy || uploading} onClick={() => void save("done", true)} className="btn-soft min-h-14 w-full text-lg" data-save="done">
        Save
      </button>
    </div>
  );

  const aiRows = [
    row("name", "Name", fields.name),
    row("brand", "Brand", fields.brand),
    row("size", "Size", fields.size),
    row("category", "Category", catName),
    row("condition", "Condition", fields.condition),
    row("paid", "Paid", priceLabel(price)),
    row("where", "Where from", shop),
  ];
  const aiMore = [row("bought", "Date bought", dateLabel(bought, today)), row("notes", "Notes", fields.notes)];
  const manualRows = [row("name", "Name", fields.name), row("paid", "Paid", priceLabel(price)), row("where", "Where from", shop), row("bought", "Date bought", dateLabel(bought, today))];
  const manualMore = [
    row("photo", "Photo", photoUrl ? "Added" : ""),
    row("brand", "Brand", fields.brand),
    row("size", "Size", fields.size),
    row("category", "Category", catName),
    row("condition", "Condition", fields.condition),
    row("notes", "Notes", fields.notes),
  ];

  return (
    <div className="space-y-4" data-wizard data-wizard-screen={view} data-wizard-path={path}>
      <input ref={itemInput} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden data-item-photo-input onChange={(e) => void onItemFile(e.target.files?.[0])} />
      <input ref={tagInput} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden data-tag-photo-input onChange={(e) => void onTagFile(e.target.files?.[0])} />

      {step && (
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Back" onClick={back} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl">←</button>
          <div className="flex-1 space-y-1.5">
            <p className="text-sm font-bold text-muted">Step {step} of 4</p>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-2 rounded-full bg-primary" style={{ width: `${step * 25}%` }} /></div>
          </div>
          <button type="button" aria-label="Close" onClick={leave} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl">✕</button>
        </div>
      )}

      {view === "photo" && (
        <div className="space-y-4">
          {banner && count > 0 && <p role="status" className="rounded-xl bg-success/10 px-3 py-2 text-sm font-bold text-success" data-wizard-banner>{banner}</p>}
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">Take a photo of the item</h1>
          <button
            type="button"
            data-tour="add-item"
            data-ai-wizard
            onClick={() => itemInput.current?.click()}
            className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-primary bg-primary-soft px-6 text-center"
            aria-label="AI Photo Wizard: take a photo of the item"
          >
            <span className="text-6xl" aria-hidden>📷</span>
            <span className="text-2xl font-extrabold text-primary">✨ AI Photo Wizard</span>
            <span className="font-semibold text-muted">Tap to take a photo. The AI reads it and fills in the details for you.</span>
          </button>
          {errorLine(error)}
          <div className="space-y-1.5">
            <button type="button" onClick={startManual} className="btn-soft min-h-14 w-full text-lg">Add Manually</button>
            <p className="text-center text-sm font-semibold text-muted">No photo reading. You type in the details yourself.</p>
          </div>
          {count > 0 && <button type="button" onClick={leave} className="min-h-12 w-full font-bold text-muted" data-wizard-finish>Finished ({count})</button>}
        </div>
      )}

      {view === "tag" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            {photoPreview && <img src={photoPreview} alt="Item" className="h-18 w-18 rounded-2xl object-cover" />}
            <p className="font-bold text-success">Photo taken</p>
          </div>
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">Got a tag?</h1>
          <p className="text-lg text-muted">A photo of the tag lets the AI read the brand and size. The tag photo isn&apos;t saved.</p>
          {errorLine(error)}
          <button type="button" onClick={() => tagInput.current?.click()} className="btn min-h-14 w-full text-lg" data-wizard-tag>🏷️ Photograph the tag</button>
          <button type="button" onClick={() => setScreen("price")} className="min-h-12 w-full font-bold text-muted" data-wizard-skip-tag>No tag, skip</button>
        </div>
      )}

      {view === "price" && (
        <div className="space-y-4">
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">What did you pay?</h1>
          <PriceEntry price={price} onChange={setPrice} />
          {errorLine(saveError)}
          {noPrice ? (
            <div className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-surface-2 text-lg font-bold text-muted">Next</div>
          ) : path === "ai" ? (
            <div className="space-y-2">
              <button type="button" disabled={busy || uploading} onClick={saveFromPrice} className="btn min-h-14 w-full text-lg" data-save="later">
                {saving ? "Saving…" : uploading ? "Uploading photo…" : "Save and add next"}
              </button>
              <button type="button" disabled={busy} onClick={() => setScreen(working ? "reading" : "review")} className="btn-soft min-h-14 w-full text-lg" data-check-now>Check details now</button>
            </div>
          ) : (
            <button type="button" onClick={onPriceNext} className="btn min-h-14 w-full text-lg">Next</button>
          )}
        </div>
      )}

      {view === "reading" && (
        <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 text-center" role="status" data-ai-working="1">
          <span className="text-6xl" aria-hidden>✨</span>
          <h1 className="text-3xl font-extrabold tracking-tight">Reading your photos</h1>
          <p className="text-lg text-muted">This takes a few seconds.</p>
        </div>
      )}

      {view === "review" && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            {(photoUrl || photoPreview) && <img src={photoUrl || photoPreview} alt="Item" className="h-18 w-18 rounded-2xl object-cover" />}
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">Check these</h1>
              <p className="text-sm font-semibold text-muted">The AI filled in what it could read.</p>
            </div>
          </div>
          {note && !note.ok && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{note.text}</p>}
          <div className="card p-0 px-4" data-wizard-rows>
            {aiRows.map((r) => <Row key={r.label} label={r.label} value={r.value} empty={r.empty} onClick={r.open} />)}
          </div>
          {accordion(aiMore)}
          {!tagBlob && <p className="text-sm font-bold text-muted">Tip: a photo of the tag fills in the brand and size.</p>}
          {saveButtons}
        </div>
      )}

      {view === "m-name" && (
        <div className="space-y-4">
          {banner && count > 0 && <p role="status" className="rounded-xl bg-success/10 px-3 py-2 text-sm font-bold text-success" data-wizard-banner>{banner}</p>}
          {ai === "used-up" && <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm font-semibold text-muted" data-ai-used-up>You&apos;ve used all of this month&apos;s photo suggestions. They come back on the 1st.</p>}
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">What is it?</h1>
          <div>
            <label className="label" htmlFor="wizard-name">Item name</label>
            <input
              id="wizard-name"
              data-tour="add-item"
              value={fields.name}
              onChange={(e) => setField("name", e.target.value)}
              maxLength={120}
              placeholder="e.g. Barbour wax jacket"
              className="field min-h-14 text-xl font-bold"
              autoComplete="off"
              enterKeyHint="next"
              onKeyDown={(e) => { if (e.key === "Enter" && fields.name.trim()) { e.preventDefault(); setScreen("price"); } }}
            />
          </div>
          {fields.name.trim() ? (
            <button type="button" onClick={() => setScreen("price")} className="btn min-h-14 w-full text-lg" data-wizard-next>Next</button>
          ) : (
            <div className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-surface-2 text-lg font-bold text-muted">Next</div>
          )}
          {aiOn && <button type="button" onClick={startCamera} className="btn-soft min-h-14 w-full text-lg">Use the camera instead</button>}
          {count > 0 && <button type="button" onClick={leave} className="min-h-12 w-full font-bold text-muted" data-wizard-finish>Finished ({count})</button>}
        </div>
      )}

      {view === "m-where" && (
        <div className="space-y-3">
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">Where from?</h1>
          <p className="text-lg text-muted">Tap one to carry on.</p>
          <div className="space-y-2.5" data-wizard-places>
            {shopNames.map((s) => <ChoiceButton key={s} label={s} selected={s.toLowerCase() === shop.toLowerCase()} onClick={() => { setShop(s); setScreen("m-review"); }} />)}
          </div>
          <div className="space-y-2 rounded-2xl bg-surface-2 p-3">
            <label className="label" htmlFor="wizard-new-shop">{shopNames.length ? "Somewhere new" : "Where did you buy it?"}</label>
            <input id="wizard-new-shop" value={newShop} onChange={(e) => setNewShop(e.target.value)} maxLength={60} placeholder="e.g. Sunday car boot" className="field" autoComplete="off" />
            {newShop.trim() && <button type="button" onClick={() => { setShop(newShop.trim()); setNewShop(""); setScreen("m-review"); }} className="btn w-full" data-wizard-new-shop>Use this place</button>}
          </div>
          <button type="button" onClick={() => { setShop(""); setScreen("m-review"); }} className="min-h-12 w-full font-bold text-muted">Skip</button>
        </div>
      )}

      {view === "m-review" && (
        <div className="space-y-3">
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight">Ready to save</h1>
          <div className="card p-0 px-4" data-wizard-rows>
            {manualRows.map((r) => <Row key={r.label} label={r.label} value={r.value} empty={r.empty} onClick={r.open} />)}
          </div>
          {accordion(manualMore)}
          {saveButtons}
        </div>
      )}

      {edit && (
        <Sheet title={{ name: "Name", brand: "Brand", size: "Size", notes: "Notes", category: "Category", condition: "Condition", where: "Where from", bought: "Date bought", paid: "What did you pay?", photo: "Photo" }[edit]} onClose={() => setEdit(null)}>
          {(edit === "name" || edit === "brand" || edit === "size") && (
            <>
              <input
                autoFocus
                aria-label={edit}
                value={fields[edit]}
                onChange={(e) => setField(edit, e.target.value)}
                maxLength={edit === "name" ? 120 : edit === "brand" ? 60 : 30}
                placeholder={edit === "name" ? "e.g. Barbour wax jacket" : edit === "brand" ? "e.g. Barbour" : "e.g. UK 12"}
                className="field min-h-14 text-xl font-bold"
                autoComplete="off"
                enterKeyHint="done"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setEdit(null); } }}
              />
              <button type="button" onClick={() => setEdit(null)} className="btn min-h-14 w-full text-lg">Done</button>
            </>
          )}
          {edit === "notes" && (
            <>
              <textarea autoFocus aria-label="notes" rows={4} maxLength={500} value={fields.notes} onChange={(e) => setField("notes", e.target.value)} placeholder="Flaws, where it's stored, ideas…" className="field text-lg" />
              <button type="button" onClick={() => setEdit(null)} className="btn min-h-14 w-full text-lg">Done</button>
            </>
          )}
          {edit === "category" && (
            <div className="max-h-[55dvh] space-y-2 overflow-y-auto">
              <ChoiceButton label="None" selected={fields.categoryId === ""} onClick={() => { setField("categoryId", ""); setEdit(null); }} />
              {categories.map((c) => <ChoiceButton key={c.id} label={c.name} selected={fields.categoryId === String(c.id)} onClick={() => { setField("categoryId", String(c.id)); setEdit(null); }} />)}
            </div>
          )}
          {edit === "condition" && (
            <div className="space-y-2">
              <ChoiceButton label="Not set" selected={fields.condition === ""} onClick={() => { setField("condition", ""); setEdit(null); }} />
              {CONDITIONS.map((c) => <ChoiceButton key={c} label={c} selected={fields.condition === c} onClick={() => { setField("condition", c); setEdit(null); }} />)}
            </div>
          )}
          {edit === "where" && (
            <div className="space-y-3">
              <div className="max-h-[40dvh] space-y-2 overflow-y-auto">
                {shopNames.map((s) => <ChoiceButton key={s} label={s} selected={s.toLowerCase() === shop.toLowerCase()} onClick={() => { setShop(s); setEdit(null); }} />)}
              </div>
              <input aria-label="New place" value={newShop} onChange={(e) => setNewShop(e.target.value)} maxLength={60} placeholder="Somewhere new, e.g. Sunday car boot" className="field" autoComplete="off" />
              {newShop.trim() && <button type="button" onClick={() => { setShop(newShop.trim()); setNewShop(""); setEdit(null); }} className="btn w-full">Use this place</button>}
            </div>
          )}
          {edit === "bought" && (
            <div className="space-y-2">
              <ChoiceButton label="Today" selected={bought === today} onClick={() => { setBought(today); setEdit(null); }} />
              <ChoiceButton label="Yesterday" selected={bought === dayBefore(today)} onClick={() => { setBought(dayBefore(today)); setEdit(null); }} />
              <label className="label" htmlFor="wizard-date">Another day</label>
              <input id="wizard-date" type="date" max={today} value={bought} onChange={(e) => { if (e.target.value && e.target.value <= today) setBought(e.target.value); }} className="field min-h-14 text-lg" />
              <button type="button" onClick={() => setEdit(null)} className="btn min-h-14 w-full text-lg">Done</button>
            </div>
          )}
          {edit === "paid" && (
            <>
              <PriceEntry price={price} onChange={setPrice} compact />
              <button type="button" onClick={() => setEdit(null)} className="btn min-h-14 w-full text-lg">Done</button>
            </>
          )}
          {edit === "photo" && (
            <div className="space-y-3">
              {photoUrl && <img src={photoUrl} alt="Item" className="max-h-64 w-full rounded-2xl object-cover" />}
              {uploading && <p className="text-sm font-bold text-muted">Uploading…</p>}
              {errorLine(error)}
              <button type="button" onClick={() => itemInput.current?.click()} className="btn min-h-14 w-full text-lg">📷 {photoUrl ? "Change photo" : "Take photo"}</button>
              {photoUrl && <button type="button" onClick={() => { uploadRun.current++; setPhotoUrl(""); setEdit(null); }} className="btn-danger min-h-12 w-full">Remove photo</button>}
              <button type="button" onClick={() => setEdit(null)} className="min-h-12 w-full font-bold text-muted">Done</button>
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}
