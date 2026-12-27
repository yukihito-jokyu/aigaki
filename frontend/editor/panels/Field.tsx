import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Editing } from "../../sync/editing.ts";
import { ColorPicker } from "./ColorPicker.tsx";
import { readHex, shownHex } from "./color.ts";
import { MIXED, type Mixed } from "./values.ts";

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
  value: T | Mixed | undefined;
  unit?: string;
  edits: Editing;
  read: (text: string) => T | undefined;
  onSave: (value: T) => Promise<void>;
};

export function Field<T extends string | number>({ edits, ...rest }: FieldProps<T>) {
  return <DraftField {...rest} draft={useDraft(edits)} />;
}

type DraftFieldProps<T> = Omit<FieldProps<T>, "edits"> & { draft: ReturnType<typeof useDraft> };

function DraftField<T extends string | number>({ label, value, unit = "", draft, read, onSave }: DraftFieldProps<T>) {
  const { text, change, confirm } = draft;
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
  const draft = useDraft(edits);
  const { text, change, confirm } = draft;
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const shown = shownHex(text, value === MIXED ? undefined : value);
  const mixed = shown === undefined && value === MIXED;
  const close = () => {
    confirm();
    setOpen(false);
  };
  return (
    <div className="color-field" ref={field}>
      <button type="button" className="field" aria-haspopup="dialog" aria-expanded={open} onClick={open ? close : () => setOpen(true)}>
        <span>{label}</span>
        <span className="color">
          {!mixed && <span className="swatch" style={{ background: shown }} />}
          {mixed ? "混在" : (shown?.toUpperCase() ?? "なし")}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <ColorPicker
          hex={shown}
          drafting={text !== undefined}
          field={field}
          onPick={(hex, onSent) =>
            change(hex.toUpperCase(), () => {
              onSent();
              return onSave(hex);
            })
          }
          onConfirm={confirm}
          onClose={close}
        >
          <DraftField label="色" value={shown?.toUpperCase() ?? ""} draft={draft} read={readHex} onSave={onSave} />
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
