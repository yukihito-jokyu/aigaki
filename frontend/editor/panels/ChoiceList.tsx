import { type CSSProperties, type RefObject, type SyntheticEvent, useLayoutEffect, useRef, useState } from "react";
import { answering, closeList, type Option, pick, rowOf } from "./choosing.ts";
import { useBeside } from "./useBeside.ts";
import type { Mixed } from "./values.ts";

export type ListProps = {
  label: string;
  value: string | Mixed;
  options: Option[];
  field: RefObject<HTMLElement | null>;
  onChoose: (value: string) => void;
  onClose: () => void;
};

export function useOpened(list: RefObject<HTMLElement | null>, field: ListProps["field"], onClose: () => void) {
  useLayoutEffect(() => list.current!.showPopover(), []);
  useBeside(list, field);
  const follow = ({ currentTarget }: SyntheticEvent) => {
    if (!currentTarget.matches(":popover-open")) onClose();
  };
  return { popover: "auto", style: { "--field": `${field.current!.offsetWidth}px` } as CSSProperties, onToggle: follow, onBlur: follow } as const;
}

function reveal(row: HTMLElement, block: "center" | "nearest") {
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block });
}

export function ChoiceList({ label, value, options, field, onChoose, onClose }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [answer] = useState(answering);
  const rows = () => [...list.current!.children] as HTMLElement[];
  const focused = () => rows().indexOf(document.activeElement as HTMLElement);

  const opened = useOpened(list, field, onClose);
  useLayoutEffect(() => {
    const at = focused();
    const row = rowOf(options, value, at);
    if (row === undefined) onClose();
    else reveal(rows()[row]!, at < 0 ? "center" : "nearest");
  }, [options.map(({ value }) => value).join("\n")]);

  const close = () => closeList(list.current!, field.current!);
  return (
    <div
      {...opened}
      ref={list}
      className="choices"
      role="listbox"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        const at = rowOf(options, value, focused())!;
        answer(event, options, at, { close, choose: () => rows()[at]!.click(), move: (to) => reveal(rows()[to]!, "nearest") });
      }}
    >
      {options.map((option) => (
        <div
          key={option.value}
          className={option.note === undefined ? "row" : "row variable"}
          role="option"
          tabIndex={-1}
          aria-selected={option.value === value}
          aria-disabled={option.disabled}
          onClick={() => pick(option, value, close, onChoose)}
        >
          {option.note === undefined ? (
            option.name
          ) : (
            <>
              <span className="name">{option.name}</span>
              <span className="places">{option.note}</span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
