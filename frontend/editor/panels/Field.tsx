import { type ReactNode, useEffect, useState } from "react";
import type { Color } from "../../render/document.ts";
import type { Editing } from "../../sync/editing.ts";
import { hexOf, withHex } from "./values.ts";

const SETTLED = 300;

function useDraft(edits: Editing, wait?: number) {
  const [text, setText] = useState<string>();
  const [{ hold, confirm }] = useState(() => edits.draft(wait));
  useEffect(() => confirm, [confirm]);
  const change = (next: string, save: () => Promise<void> | undefined) => {
    setText(next);
    hold(save, () => setText((now) => (now === next ? undefined : now)));
  };
  return { text, change, confirm };
}

type FieldProps<T> = {
  label: string;
  value: T;
  edits: Editing;
  read: (text: string) => T | undefined;
  onSave: (value: T) => Promise<void>;
};

export function Field<T extends string | number>({ label, value, edits, read, onSave }: FieldProps<T>) {
  const { text, change, confirm } = useDraft(edits);
  const type = (text: string) =>
    change(text, () => {
      const next = read(text);
      return next === undefined ? undefined : onSave(next);
    });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector("input")!.blur();
      }}
    >
      <Labeled label={label}>
        <input value={text ?? value} onChange={(event) => type(event.target.value)} onBlur={confirm} />
      </Labeled>
    </form>
  );
}

type ColorFieldProps = { label: string; value?: Color; edits: Editing; onSave: (value: Color) => Promise<void> };

export function ColorField({ label, value, edits, onSave }: ColorFieldProps) {
  const { text, change, confirm } = useDraft(edits, SETTLED);
  const shown = text ?? (value && hexOf(value));
  const pick = (hex: string) => change(hex, () => onSave(withHex(hex, value)));
  return (
    <Labeled label={label}>
      <span className="color">
        <span className="swatch" style={{ background: shown }} />
        {shown?.toUpperCase() ?? "なし"}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
      <input type="color" value={shown ?? "#ffffff"} onChange={(event) => pick(event.target.value)} onBlur={confirm} />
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
