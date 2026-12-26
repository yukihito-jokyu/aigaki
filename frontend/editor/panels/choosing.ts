import { MIXED, type Mixed } from "./values.ts";

export type Option = { value: string; name: string; disabled?: boolean };

const TYPED_TOGETHER = 1000;

const usableOf = (options: Option[]) => options.flatMap(({ disabled }, index) => (disabled ? [] : [index]));

export const canOpen = (options: Option[]) => usableOf(options).length > 0;

export const shownOf = (options: Option[], value: string | Mixed) => (value === MIXED ? "混在" : options.find((option) => option.value === value)?.name);

export function startOf(options: Option[], value: string | Mixed): number | undefined {
  const chosen = options.findIndex((option) => option.value === value);
  return chosen < 0 ? usableOf(options)[0] : chosen;
}

function seeking() {
  let typed = "";
  let last = 0;
  return (options: Option[], at: number, key: string, now: number): number | undefined => {
    const usable = usableOf(options);
    if (key === "ArrowDown") return usable.find((index) => index > at) ?? at;
    if (key === "ArrowUp") return usable.filter((index) => index < at).at(-1) ?? at;
    if (typed && now - last >= TYPED_TOGETHER) typed = "";
    if (key === "Enter" || (key === " " && !typed)) return undefined;
    if (key.length > 1) return at;
    typed += key.toLowerCase();
    last = now;
    return usable.find((index) => options[index]!.name.toLowerCase().startsWith(typed)) ?? at;
  };
}

type Press = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "timeStamp" | "preventDefault" | "stopPropagation">;

export function answering() {
  const seek = seeking();
  return (event: Press, options: Option[], at: number, { close, choose, move }: { close: () => void; choose: () => void; move: (to: number) => void }) => {
    const { key, metaKey, ctrlKey, altKey, timeStamp } = event;
    if (metaKey || ctrlKey || altKey) return;
    event.stopPropagation();
    if (key === "Tab") return close();
    event.preventDefault();
    if (key === "Escape") return close();
    const to = seek(options, at, key, timeStamp);
    if (to === undefined) choose();
    else if (to !== at) move(to);
  };
}

export function closeList(list: Pick<HTMLElement, "hidePopover">, field: Pick<HTMLElement, "focus">) {
  list.hidePopover();
  field.focus();
}

export function pick({ value, disabled }: Option, now: string | Mixed, close: () => void, onChoose: (value: string) => void) {
  if (disabled) return;
  close();
  if (value !== now) onChoose(value);
}
