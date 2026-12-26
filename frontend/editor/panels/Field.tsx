import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editing } from "../../sync/editing.ts";
import { ChoiceList } from "./ChoiceList.tsx";
import type { Option } from "./choosing.ts";
import { ColorPicker } from "./ColorPicker.tsx";
import { readHex, shownHex } from "./color.ts";
import { MIXED, type Mixed, readName } from "./values.ts";

const UNKNOWN = "\u0000";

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
  edits: Editing;
  read: (text: string) => T | undefined;
  onSave: (value: T) => Promise<void>;
};

export function Field<T extends string | number>({ edits, ...rest }: FieldProps<T>) {
  return <DraftField {...rest} draft={useDraft(edits)} />;
}

type DraftFieldProps<T> = Omit<FieldProps<T>, "edits"> & { draft: ReturnType<typeof useDraft> };

function DraftField<T extends string | number>({ label, value, draft, read, onSave }: DraftFieldProps<T>) {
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
          value={text ?? (value === MIXED ? "" : (value ?? ""))}
          placeholder={value === MIXED ? "混在" : value === undefined ? "自動" : undefined}
          onChange={(event) => type(event.target.value)}
          onBlur={confirm}
        />
      </Labeled>
    </form>
  );
}

type LongFieldProps = { label: string; value: string; edits: Editing; onSave: (value: string) => void };

export function LongField({ label, value, edits, onSave }: LongFieldProps) {
  const { text, change, confirm } = useDraft(edits);
  const shown = text ?? value;
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const { style } = field.current!;
    style.height = "";
    style.height = `${field.current!.scrollHeight}px`;
  }, [shown]);
  return (
    <textarea
      ref={field}
      className="long-field"
      aria-label={label}
      rows={1}
      value={shown}
      onChange={({ target }) =>
        change(target.value, () => {
          if (readName(target.value)) onSave(target.value);
          return undefined;
        })
      }
      onBlur={confirm}
    />
  );
}

type ChoiceProps = {
  label: string;
  value: string | Mixed;
  options: Option[];
  loading?: string;
  onChoose: (value: string) => void;
};

export function Choice({ label, value, options, loading, onChoose }: ChoiceProps) {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={field}
        type="button"
        className="field"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={options.length === 0}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <span>{label}</span>
        <span className="chosen">{value === MIXED ? "混在" : options.find((option) => option.value === value)?.name}</span>
        <Chevron />
      </button>
      {open && (
        <ChoiceList
          label={label}
          value={value}
          options={loading ? [...options, { value: UNKNOWN, name: loading, disabled: true }] : options}
          field={field}
          onChoose={onChoose}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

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
          <Chevron />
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
