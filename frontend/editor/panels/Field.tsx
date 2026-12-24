import { type ReactNode, useState } from "react";
import type { Color } from "../../render/document.ts";
import { hexOf, whenSettled, withHex } from "./values.ts";

const SETTLED = 300;

function useDraft(value: string | undefined) {
  const [draft, setDraft] = useState<string>();
  const [from, setFrom] = useState(value);
  if (value !== from) {
    setFrom(value);
    setDraft(undefined);
  }
  return [draft, setDraft] as const;
}

type FieldProps<T> = { label: string; value: T; read: (text: string) => T | undefined; onSave: (value: T) => Promise<void> };

export function Field<T extends string | number>({ label, value, read, onSave }: FieldProps<T>) {
  const [draft, setDraft] = useDraft(`${value}`);
  const drop = () => setDraft(undefined);
  const save = () => {
    if (draft === undefined) return;
    const next = read(draft);
    if (next === undefined || next === value) drop();
    else onSave(next).catch(drop);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector("input")!.blur();
      }}
    >
      <Labeled label={label}>
        <input value={draft ?? value} onChange={(event) => setDraft(event.target.value)} onBlur={save} />
      </Labeled>
    </form>
  );
}

export function ColorField({ label, value, onSave }: { label: string; value?: Color; onSave: (value: Color) => Promise<void> }) {
  const now = value && hexOf(value);
  const [draft, setDraft] = useDraft(now);
  const [settling] = useState(() => whenSettled(SETTLED));
  const shown = draft ?? now;
  const pick = (hex: string) => {
    setDraft(hex);
    settling.later(() => {
      if (hex !== now) onSave(withHex(hex, value)).catch(() => setDraft(undefined));
    });
  };
  return (
    <Labeled label={label}>
      <span className="color">
        <span className="swatch" style={{ background: shown }} />
        {shown?.toUpperCase() ?? "なし"}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
      <input type="color" value={shown ?? "#ffffff"} onChange={(event) => pick(event.target.value)} onBlur={settling.now} />
    </Labeled>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
