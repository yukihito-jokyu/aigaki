import { type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { answering, closeList, type Option, pick, startOf } from "./choosing.ts";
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

function reveal(row: HTMLElement | undefined, block: "center" | "nearest") {
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block });
}

export function ChoiceList({ label, value, options, field, onChoose, onClose }: ChoiceListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [answer] = useState(answering);
  const rows = () => [...list.current!.children] as HTMLElement[];

  useLayoutEffect(() => list.current!.showPopover(), []);
  useBeside(list, field);
  useLayoutEffect(() => reveal(rows()[startOf(options, value) ?? 0], "center"), [options.length]);

  const close = () => closeList(list.current!, field.current!);
  return (
    <div
      ref={list}
      className="choices"
      style={{ "--field": `${field.current!.offsetWidth}px` } as CSSProperties}
      popover="auto"
      role="listbox"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        const at = rows().indexOf(document.activeElement as HTMLElement);
        answer(event, options, at, { close, choose: () => rows()[at]?.click(), move: (to) => reveal(rows()[to], "nearest") });
      }}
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
          onClick={() => pick(option, value, close, onChoose)}
        >
          {option.name}
        </div>
      ))}
    </div>
  );
}
