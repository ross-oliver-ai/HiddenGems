"use client";

import { useEffect, useState } from "react";
import { pressKey, priceLabel, QUICK_PRICES } from "@/lib/wizard";

/** How far the on-screen keyboard is covering the bottom of the page, so a sheet can sit just above it. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setHeight(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return height;
}

/** A panel that slides up from the bottom of the screen over a dimmed page, and stays above the keyboard. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const keyboard = useKeyboardHeight();
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title} data-wizard-sheet={title}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45" />
      <div
        className="absolute inset-x-0 max-h-[85dvh] space-y-3 overflow-y-auto rounded-t-3xl border-t border-border bg-background p-4 shadow-2xl"
        style={{ bottom: keyboard, paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-extrabold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full text-2xl text-muted">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** One big tappable choice in a list. */
export function ChoiceButton({ label, selected, onClick }: { label: string; selected?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`flex min-h-14 w-full items-center justify-between rounded-2xl border-2 px-5 text-left text-lg font-extrabold ${selected ? "border-primary bg-primary-soft" : "border-border bg-surface"}`}
    >
      <span>{label}</span>
      {selected && <span aria-hidden className="text-primary">✓</span>}
    </button>
  );
}

/** The amount, the quick-price chips and the number pad. */
export function PriceEntry({ price, onChange, compact = false }: { price: string; onChange: (p: string) => void; compact?: boolean }) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];
  return (
    <div className="space-y-3" data-price-entry>
      <p className={`text-center font-extrabold ${compact ? "text-5xl" : "text-6xl"} ${price === "" ? "text-muted/50" : ""}`} aria-live="polite" data-price-amount>
        {priceLabel(price)}
      </p>
      <div className="flex flex-wrap justify-center gap-2" data-price-buttons>
        {QUICK_PRICES.map((p) => {
          const on = price !== "" && parseFloat(price) === p;
          return (
            <button
              key={p}
              type="button"
              onClick={() => onChange(String(p))}
              className={`min-h-12 min-w-14 rounded-full px-4 text-lg font-extrabold ${on ? "bg-primary text-primary-contrast" : "border-2 border-border bg-surface text-primary"}`}
            >
              £{p}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === "del" ? "Delete" : k === "." ? "Point" : k}
            onClick={() => onChange(pressKey(price, k))}
            className="min-h-13 rounded-2xl bg-surface text-2xl font-extrabold shadow-[0_1px_0_var(--border)] active:bg-surface-2"
          >
            {k === "del" ? "⌫" : k}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A temporary address for showing a photo that is still in memory (not uploaded yet). */
export function useBlobPreview(blob: Blob | null): string {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    const t = setTimeout(() => setUrl(made), 0);
    return () => {
      clearTimeout(t);
      URL.revokeObjectURL(made);
      setUrl("");
    };
  }, [blob]);
  return url;
}

/** One line in a review list: a label, the current value, and an arrow. Tapping it opens the editor for that field. */
export function Row({ label, value, empty, onClick }: { label: string; value: string; empty?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} data-row={label} className="flex min-h-13 w-full items-center justify-between gap-3 border-b border-border py-2 text-left last:border-b-0">
      <span className="shrink-0 text-sm font-bold text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={`truncate text-right font-extrabold ${empty ? "text-primary" : ""}`}>{value}</span>
        <span aria-hidden className="text-muted">›</span>
      </span>
    </button>
  );
}
