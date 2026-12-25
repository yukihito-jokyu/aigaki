import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editing } from "../../sync/editing.ts";
import { MIXED, type Mixed, readName } from "./values.ts";

const SETTLED = 300;

const UNKNOWN = "\u0000";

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
  options: { value: string; name: string }[];
  loading?: string;
  onChoose: (value: string) => void;
};

export function Choice({ label, value, options, loading, onChoose }: ChoiceProps) {
  const known = options.some((option) => option.value === value);
  return (
    <Labeled label={label}>
      <select value={known ? (value as string) : UNKNOWN} disabled={options.length === 0} onChange={(event) => onChoose(event.target.value)}>
        {!known && (
          <option value={UNKNOWN} disabled hidden>
            {value === MIXED ? "混在" : ""}
          </option>
        )}
        {options.map(({ value, name }) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
        {loading && <option disabled>{loading}</option>}
      </select>
      <Chevron />
    </Labeled>
  );
}

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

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
        <Chevron />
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
