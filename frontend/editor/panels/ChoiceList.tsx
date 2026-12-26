import { type CSSProperties, type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { type Option, seeking } from "./choosing.ts";
import { useBeside } from "./useBeside.ts";
import type { Mixed } from "./values.ts";

type ChoiceListProps = {
  label: string;
  value: string | Mixed;
  options: Option[];
  field: RefObject<HTMLElement | null>;
  onChoose: (value: string) => void;
  onClose: () => void;
};

function reveal(row: Element | null | undefined, block: "center" | "nearest") {
  (row as HTMLElement | null | undefined)?.focus({ preventScroll: true });
  row?.scrollIntoView({ block });
}

export function ChoiceList({ label, value, options, field, onChoose, onClose }: ChoiceListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [seek] = useState(seeking);

  useLayoutEffect(() => list.current!.showPopover(), []);
  useBeside(list, field);
  useLayoutEffect(() => {
    const row = (found: string) => list.current!.querySelector(`[role=option]${found}`);
    reveal(row("[aria-selected=true]") ?? row(":not([aria-disabled=true])"), "center");
  }, [options.length]);

  const close = () => {
    list.current!.hidePopover();
    field.current!.focus();
  };
  const press = (event: KeyboardEvent) => {
    const { key, metaKey, ctrlKey, altKey, timeStamp } = event;
    if (metaKey || ctrlKey || altKey) return;
    event.stopPropagation();
    if (key === "Tab") return close();
    event.preventDefault();
    if (key === "Escape") return close();
    const rows = [...list.current!.children] as HTMLElement[];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = seek(options, at, key, timeStamp);
    if (to === undefined) rows[at]?.click();
    else if (to !== at) reveal(rows[to], "nearest");
  };

  return (
    <div
      ref={list}
      className="choices"
      style={{ "--field": `${field.current!.offsetWidth}px` } as CSSProperties}
      popover="auto"
      role="listbox"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={press}
      onToggle={({ newState }) => {
        if (newState === "closed") onClose();
      }}
    >
      {options.map((option) => (
        <div
          key={option.value}
          className="row"
          role="option"
          tabIndex={-1}
          aria-selected={option.value === value}
          aria-disabled={option.disabled}
          onClick={() => {
            if (option.disabled) return;
            close();
            if (option.value !== value) onChoose(option.value);
          }}
        >
          {option.name}
        </div>
      ))}
    </div>
  );
}
