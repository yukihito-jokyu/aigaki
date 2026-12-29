import { hintOf, MIXED, type Mixed } from "./values.ts";

export type Option = { value: string; name: string; note?: string; disabled?: boolean };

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
