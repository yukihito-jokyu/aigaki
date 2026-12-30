import { converting } from "../canvas/caret.ts";
import { hintOf, MIXED, type Mixed } from "./values.ts";

export type Option = { value: string; name: string; disabled?: boolean };

export const LOADING = "\u0000";

const TYPED_TOGETHER = 1000;

const STEPS: { [key: string]: number } = { ArrowDown: 1, ArrowUp: -1, PageDown: 9, PageUp: -9, End: Infinity, Home: -Infinity };

const usableOf = (options: Option[]) => options.flatMap(({ disabled }, index) => (disabled ? [] : [index]));

export const canOpen = (options: Option[]) => usableOf(options).length > 0;

export const shownOf = (options: Option[], value: string | Mixed) => (value === MIXED ? hintOf(value) : options.find((option) => option.value === value)?.name);

export function startOf(options: Option[], value: string | Mixed): number | undefined {
  const chosen = options.findIndex((option) => option.value === value);
  return chosen < 0 ? usableOf(options)[0] : chosen;
}

export const rowOf = (options: Option[], value: string | Mixed, focused: number) => (focused < 0 ? startOf(options, value) : focused);

const TO_HIRAGANA = "ァ".charCodeAt(0) - "ぁ".charCodeAt(0);

const folded = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶヽヾ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - TO_HIRAGANA))
    .replace(/\s/g, "");

export type Matching = (typed: string) => Option[];

export function matchingIn(options: Option[]): Matching {
  const names = options.map(({ name }) => folded(name));
  return (typed) => {
    const part = folded(typed);
    return options.filter(({ value }, index) => value === LOADING || names[index]!.includes(part));
  };
}

export type Search = { typed: string; moved?: string };

export const sought = (matching: Matching, typed: string, before: Search, unsettled: boolean): Search => ({ typed: unsettled && !matching(typed).length ? before.typed : typed });

export const foundRow = (found: Option[], value: string | Mixed, { typed, moved }: Search): number =>
  rowOf(found, typed.trim() ? MIXED : value, found.findIndex((option) => option.value === moved)) ?? -1;

export function countOf(found: Option[], label: string, typed: string): string {
  if (!found.length) return `当てはまる${label}がありません`;
  if (!typed.trim()) return "";
  return found.find(({ value }) => value === LOADING)?.name ?? `${found.length}件`;
}

function seeking() {
  let typed = "";
  let last = 0;
  return (options: Option[], at: number, key: string, now: number): number | undefined => {
    const usable = usableOf(options);
    const step = STEPS[key];
    if (step) {
      const ahead = step > 0 ? usable.filter((index) => index > at) : usable.filter((index) => index < at).reverse();
      return ahead[Math.min(Math.abs(step), ahead.length) - 1] ?? at;
    }
    if (typed && now - last >= TYPED_TOGETHER) typed = "";
    if (key === "Enter" || (key === " " && !typed)) return undefined;
    if (key.length > 1) return at;
    typed += key.toLowerCase();
    last = now;
    return usable.find((index) => options[index]!.name.toLowerCase().startsWith(typed)) ?? at;
  };
}

export const steers = (event: Pick<KeyboardEvent, "key" | "isComposing" | "keyCode">) =>
  !converting(event) && (event.key in STEPS || ["Enter", "Escape", "Tab"].includes(event.key));

type Press = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat" | "timeStamp" | "preventDefault" | "stopPropagation">;

export function opening(event: Pick<Press, "key" | "repeat" | "preventDefault">, open: () => void) {
  const { key, repeat } = event;
  const arrow = key === "ArrowDown" || key === "ArrowUp";
  if (arrow || (repeat && (key === "Enter" || key === " "))) event.preventDefault();
  if (arrow) open();
}

export function answering() {
  const seek = seeking();
  return (event: Press, options: Option[], at: number, { close, choose, move }: { close: () => void; choose: () => void; move: (to: number) => void }) => {
    const { key, metaKey, ctrlKey, altKey, repeat, timeStamp } = event;
    if (metaKey || ctrlKey || altKey) return;
    event.stopPropagation();
    if (key === "Tab") return close();
    event.preventDefault();
    if (key === "Escape") return close();
    const to = seek(options, at, key, timeStamp);
    if (to === undefined) {
      if (!repeat) choose();
    } else if (to !== at) move(to);
  };
}

export function closeList(list: Pick<HTMLElement, "hidePopover">, field: Pick<HTMLElement, "focus">) {
  list.hidePopover();
  field.focus();
}

export function pick({ value, disabled }: Option, now: string | Mixed, close: () => void, onChoose: (value: string) => void) {
  if (disabled && value !== now) return;
  close();
  if (value !== now) onChoose(value);
}
