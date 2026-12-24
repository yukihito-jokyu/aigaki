import { type ReactNode, useEffect, useState } from "react";
import type { Editing } from "../../sync/editing.ts";
import { MIXED, type Mixed } from "./values.ts";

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
  value: T | Mixed | undefined;
  unit?: string;
  edits: Editing;
  read: (text: string) => T | undefined;
  onSave: (value: T) => Promise<void>;
};

export function Field<T extends string | number>({ label, value, unit = "", edits, read, onSave }: FieldProps<T>) {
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
        <input
          value={text ?? (value === MIXED || value === undefined ? "" : `${value}${unit}`)}
          placeholder={value === MIXED ? "混在" : undefined}
          onChange={(event) => type(event.target.value)}
          onBlur={confirm}
        />
      </Labeled>
    </form>
  );
}

type ColorFieldProps = { label: string; value: string | Mixed | undefined; edits: Editing; onSave: (hex: string) => Promise<void> };

export function ColorField({ label, value, edits, onSave }: ColorFieldProps) {
  const { text, change, confirm } = useDraft(edits, SETTLED);
  const mixed = text === undefined && value === MIXED;
  const shown = text ?? (value === MIXED ? undefined : value);
  return (
    <Labeled label={label}>
      <span className="color">
        {!mixed && <span className="swatch" style={{ background: shown }} />}
        {mixed ? "混在" : (shown?.toUpperCase() ?? "なし")}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
      <input type="color" value={shown ?? "#ffffff"} onChange={({ target: { value: hex } }) => change(hex, () => onSave(hex))} onBlur={confirm} />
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
