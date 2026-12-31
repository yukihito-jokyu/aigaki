import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Color } from "../../render/document.ts";
import type { Editing, Sent } from "../../sync/editing.ts";
import { SMALLEST_DRAG } from "../tools/frames.ts";
import { ChoiceList } from "./ChoiceList.tsx";
import { canOpen, LOADING, opening, type Option, shownOf } from "./choosing.ts";
import { ColorPicker } from "./ColorPicker.tsx";
import { readHex, shownHex } from "./color.ts";
import { fitHeight } from "./scroll.ts";
import { SearchList } from "./SearchList.tsx";
import { hintOf, MIXED, type Mixed, spokenOf } from "./values.ts";
import type { Binding, NumberBinding } from "./variables.ts";

function useDraft(edits: Editing) {
  const [text, setText] = useState<string>();
  const [{ hold, confirm }] = useState(() => edits.draft());
  useEffect(() => confirm, [confirm]);
  const typing = useRef(false);
  const arrived = useRef<string>(undefined);
  const refused = useRef(false);
  const drop = (dropped: string | undefined) => setText((now) => (now === dropped ? undefined : now));
  const change = (next: string, save: () => Sent | undefined, typed = true) => {
    typing.current = typed;
    arrived.current = undefined;
    setText(next);
    hold(save, (refusal) => {
      refused.current = typing.current && !!refusal;
      if (typing.current && !refusal) arrived.current = next;
      else drop(next);
    });
  };
  const leaveField = () => {
    if (document.querySelector("dialog[open]")) return;
    typing.current = false;
    refused.current = false;
    confirm();
    drop(arrived.current);
  };
  return { text, change, confirm: leaveField, refused };
}

type FieldProps<T> = {
  label: string;
  value: T | Mixed | undefined;
  unit?: string;
  edits: Editing;
  binding?: NumberBinding;
  read: (text: string) => T | undefined;
  onSave: (value: T) => Sent | undefined;
};

export function Field<T extends string | number>({ edits, ...rest }: FieldProps<T>) {
  return <DraftField {...rest} draft={useDraft(edits)} />;
}

type DraftFieldProps<T> = Omit<FieldProps<T>, "edits"> & { draft: ReturnType<typeof useDraft> };

function DraftField<T extends string | number>({ label, value, unit, binding, draft, read, onSave }: DraftFieldProps<T>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const variable = binding?.options.find(({ value }) => value === binding.bound)?.name;
  return (
    <form onSubmit={leave}>
      <Labeled label={label}>
        <DraftInput label={label} value={value} unit={unit} draft={draft} read={read} onSave={onSave} />
        {binding && (
          <button
            ref={button}
            type="button"
            className={binding.bound === undefined ? "bind" : "bind bound"}
            tabIndex={0}
            title={variable ?? (canOpen(binding.options) ? "変数から選ぶ" : "使える数値の変数がありません")}
            aria-label={variable ? `${label}の変数、${variable}` : `${label}の変数`}
            aria-haspopup="listbox"
            aria-expanded={open}
            disabled={!canOpen(binding.options)}
            onClick={() => setOpen(!open)}
            onKeyDown={(event) => opening(event, () => setOpen(true))}
          >
            変数
          </button>
        )}
      </Labeled>
      {binding && open && (
        <ChoiceList label={`${label}の変数`} value={binding.bound ?? MIXED} options={binding.options} field={button} onChoose={binding.onChoose} onClose={() => setOpen(false)} />
      )}
    </form>
  );
}

const leave = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  event.currentTarget.querySelector("input")?.blur();
};

function DraftInput<T extends string | number>({ label, value, unit = "", draft, read, onSave }: DraftFieldProps<T>) {
  const { text, change, confirm, refused } = draft;
  const shown = text ?? (value === MIXED || value === undefined ? "" : `${value}${unit}`);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (text === undefined && (refused.current || document.activeElement === input.current)) input.current!.select();
  }, [shown]);
  const enteringAt = useRef<number>(undefined);
  const selectOnEntry = ({ clientX }: { clientX: number }) => {
    const { selectionStart, selectionEnd } = input.current!;
    const pressed = enteringAt.current !== undefined && (selectionStart === selectionEnd || Math.abs(clientX - enteringAt.current) < SMALLEST_DRAG);
    if (pressed || document.activeElement !== input.current) input.current!.select();
    enteringAt.current = undefined;
  };
  const type = (text: string) =>
    change(text, () => {
      const next = read(text);
      return next === undefined ? undefined : onSave(next);
    });
  return (
    <input
      ref={input}
      aria-label={spokenOf(label, value)}
      value={shown}
      placeholder={hintOf(value)}
      onChange={(event) => type(event.target.value)}
      onMouseDown={({ clientX, detail }) => {
        enteringAt.current = document.activeElement === input.current ? undefined : clientX;
        if (enteringAt.current !== undefined || detail === 2) getSelection()!.removeAllRanges();
      }}
      onClick={selectOnEntry}
      onDragStart={(event) => event.preventDefault()}
      onBlur={() => {
        if (text === undefined && enteringAt.current !== undefined && document.querySelector("dialog[open]")) input.current!.select();
        confirm();
      }}
    />
  );
}

type SizeFieldProps = Omit<FieldProps<number>, "unit" | "binding"> & { sizing: string | Mixed; options: Option[]; onSizing: (sizing: string) => void };

export function SizeField({ label, value, sizing, options, edits, read, onSave, onSizing }: SizeFieldProps) {
  const draft = useDraft(edits);
  return (
    <form className="sizing" onSubmit={leave}>
      <Choice label={label} value={sizing} options={options} onChoose={onSizing} />
      {sizing === "" && <DraftInput label={label} value={value} draft={draft} read={read} onSave={onSave} />}
    </form>
  );
}

type LongFieldProps = { label: string; value: string; edits: Editing; onSave: (value: string) => Sent | undefined };

export function LongField({ label, value, edits, onSave }: LongFieldProps) {
  const { text, change, confirm } = useDraft(edits);
  const shown = text ?? value;
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => fitHeight(field.current!), [shown]);
  return (
    <textarea
      ref={field}
      className="long-field"
      aria-label={label}
      rows={1}
      value={shown}
      onChange={({ target }) => change(target.value, () => onSave(target.value))}
      onBlur={confirm}
    />
  );
}

export type ChoiceProps = {
  label: string;
  value: string | Mixed;
  options: Option[];
  loading?: string;
  search?: boolean;
  title?: string;
  onChoose: (value: string) => void;
};

export function Choice({ label, value, options, loading, search, title, onChoose }: ChoiceProps) {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLButtonElement>(null);
  const List = search ? SearchList : ChoiceList;
  return (
    <>
      <button
        ref={field}
        type="button"
        className="field"
        title={title}
        tabIndex={0}
        aria-label={value === MIXED ? spokenOf(label, value) : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={!canOpen(options)}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => opening(event, () => setOpen(true))}
      >
        <span>{label}</span>
        <span className="chosen">{shownOf(options, value)}</span>
        <Chevron />
      </button>
      {open && (
        <List
          label={label}
          value={value}
          options={loading ? [...options, { value: LOADING, name: loading, disabled: true }] : options}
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

type ColorFieldProps = {
  label: string;
  value: string | Mixed | undefined;
  edits: Editing;
  binding?: Binding<Color>;
  onSave: (hex: string) => Sent;
  onName?: (hex: string) => void;
};

export function ColorField({ label, value, edits, binding, onSave, onName }: ColorFieldProps) {
  const draft = useDraft(edits);
  const { text, change, confirm } = draft;
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const shown = shownHex(text, value === MIXED ? undefined : value);
  const mixed = shown === undefined && value === MIXED;
  const variable = text === undefined ? binding?.variables.find(({ id }) => id === binding.bound) : undefined;
  const close = () => {
    confirm();
    setOpen(false);
  };
  return (
    <div className="color-field" ref={field}>
      <button
        type="button"
        className="field"
        aria-label={mixed ? spokenOf(label, value) : undefined}
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={open ? close : () => setOpen(true)}
      >
        <span>{label}</span>
        <span className="color">
          {!mixed && <span className="swatch" style={{ background: shown }} />}
          <span className="name">{variable?.name ?? (mixed ? hintOf(value) : (shown?.toUpperCase() ?? "なし"))}</span>
          <Chevron />
        </span>
      </button>
      {open && (
        <ColorPicker
          hex={shown}
          drafting={text !== undefined}
          field={field}
          binding={binding}
          onPick={(hex, onSent) =>
            change(
              hex.toUpperCase(),
              () => {
                onSent();
                return onSave(hex);
              },
              false,
            )
          }
          onConfirm={confirm}
          onClose={close}
          onName={
            onName && shown !== undefined
              ? () => {
                  field.current!.querySelector("button")!.focus();
                  close();
                  onName(shown);
                }
              : undefined
          }
        >
          <DraftField label="色" value={mixed ? value : (shown?.toUpperCase() ?? "")} draft={draft} read={readHex} onSave={onSave} />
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
