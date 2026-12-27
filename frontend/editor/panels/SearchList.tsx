import { type SyntheticEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ListProps, useOpened } from "./ChoiceList.tsx";
import { answering, closeList, countOf, foundRow, matchingIn, type Option, pick, sought, steers } from "./choosing.ts";

export function SearchList({ label, value, options, field, onChoose, onClose }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [answer] = useState(answering);
  const [typed, setTyped] = useState("");
  const [moved, setMoved] = useState<string>();
  const matching = useMemo(() => matchingIn(options), [options]);
  const found = matching(typed);
  const at = foundRow(found, value, typed, moved);
  const idOf = (option: Option | undefined) => option && `${id}-${encodeURIComponent(option.value)}`;
  const opened = useOpened(list, field, onClose);

  useLayoutEffect(() => input.current!.focus(), []);
  useLayoutEffect(() => {
    document.getElementById(idOf(found[at]) ?? "")?.scrollIntoView({ block: moved === undefined ? "center" : "nearest" });
  }, [typed, moved, options.length]);

  const close = () => closeList(list.current!, field.current!);
  const choose = (option: Option) => pick(option, value, close, onChoose);
  const seek = (unsettled: boolean) => {
    setTyped(sought(matching, input.current!.value, typed, unsettled));
    setMoved(undefined);
  };
  const keepFocus = (event: SyntheticEvent) => {
    if (event.target !== input.current) event.preventDefault();
  };
  return (
    <div {...opened} ref={list} className="choices searched" onMouseDown={keepFocus}>
      <input
        ref={input}
        role="combobox"
        aria-label={`${label}を探す`}
        aria-expanded
        aria-autocomplete="list"
        aria-controls={id}
        aria-activedescendant={idOf(found[at])}
        placeholder="名前の一部を入力"
        onChange={({ nativeEvent }) => seek((nativeEvent as InputEvent).isComposing)}
        onCompositionEnd={() => seek(false)}
        onKeyDown={(event) => {
          if (steers(event.nativeEvent)) answer(event, found, at, { close, choose: () => found[at] && choose(found[at]), move: (to) => setMoved(found[to]!.value) });
        }}
      />
      <p role="status" className={found.length ? "unseen" : undefined}>
        {countOf(found, label, typed)}
      </p>
      <div id={id} className="rows" role="listbox" aria-label={label}>
        {found.map((option, index) => (
          <div
            key={option.value}
            id={idOf(option)}
            className="row"
            role="option"
            aria-selected={option.value === value}
            aria-disabled={option.disabled}
            data-at={index === at || undefined}
            onClick={() => choose(option)}
          >
            {option.name}
          </div>
        ))}
      </div>
    </div>
  );
}
