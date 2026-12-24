import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Color } from "../../render/document.ts";
import type { Editing } from "../../sync/editing.ts";
import { ColorPicker } from "./ColorPicker.tsx";
import { readHex } from "./color.ts";
import { hexOf, withHex } from "./values.ts";

function useDraft(edits: Editing) {
  const [text, setText] = useState<string>();
  const [{ hold, confirm }] = useState(() => edits.draft());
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
  const { text, change, confirm } = useDraft(edits);
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const shown = text ?? (value && hexOf(value));
  const save = (hex: string) => onSave(withHex(hex, value));
  const close = () => {
    confirm();
    setOpen(false);
  };
  return (
    <div className="color-field" ref={field}>
      <button type="button" className="field" aria-haspopup="dialog" aria-expanded={open} onClick={open ? close : () => setOpen(true)}>
        <span>{label}</span>
        <span className="color">
          <span className="swatch" style={{ background: shown }} />
          {shown?.toUpperCase() ?? "なし"}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <ColorPicker
          hex={shown}
          field={field}
          onPick={(hex, onSent) =>
            change(hex, () => {
              onSent();
              return save(hex);
            })
          }
          onConfirm={confirm}
          onClose={close}
        >
          <Field label="色" value={shown?.toUpperCase() ?? ""} edits={edits} read={readHex} onSave={save} />
        </ColorPicker>
      )}
    </div>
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
