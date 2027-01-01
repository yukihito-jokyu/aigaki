import { memo, type MouseEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { COMPONENT, LayerIcon } from "../../files/icons.tsx";
import type { Element } from "../../render/document.ts";
import { dragHandlers } from "../tools/drag.ts";
import { toggled } from "../tools/selection.ts";
import { ToolIcon } from "../tools/ToolBar.tsx";
import { Ghost } from "./Ghost.tsx";
import { type Box, grab } from "./grab.ts";
import { ancestorsOf, clickedRow, dragOn, type Drop, dropAt, endsDrag, type Fix, heightIn, heldRow, type Layer, type Layers, lineIn, marked, menuRow, opening, picked, pulled, type RowPress, rowsOf } from "./layers.ts";
import { scrollStep } from "./scroll.ts";

const INDENT = 18;

const OPENED = "M6 9l6 6 6-6";
const CLOSED = "M9 6l6 6-6 6";
const HIDDEN = "M4 4l16 16M10 6.200A9 9 0 0121 12a14 14 0 01-2.500 3.200M6 8a14 14 0 00-3 4c2 4 5.500 6 9 6 1.200 0 2.400-.2 3.500-.7";
const LOCKED = "M7.500 11h9a2.500 2.500 0 012.500 2.500v4a2.500 2.500 0 01-2.500 2.500h-9A2.500 2.500 0 015 17.500v-4A2.500 2.500 0 017.500 11zM8.500 11V8a3.500 3.500 0 017 0v3";
const PATH = "M5 19l2-8 7-5 4 4-5 7zM5 19l6-6";
const IMAGE = "M6 5h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2zM5 17l5-4 3 2 3-3 4 4";
const GROUP = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";

const DRAWN = ["frame", "rectangle", "ellipse", "line", "polygon", "text"] as const;

function KindIcon({ element }: { element: Element }) {
  const tool = DRAWN.find((kind) => element[kind]);
  return tool ? <ToolIcon tool={tool} size={14} /> : <LayerIcon path={element.path || element.combined ? PATH : element.image ? IMAGE : element.instance ? COMPONENT : GROUP} />;
}

type RowProps = { layer: Layer; opened: boolean; current: boolean; target: boolean };

const Row = memo(function Row({ layer: { id, name, element, within, original, covered, fix }, opened, current, target }: RowProps) {
  const left = within.length * INDENT;
  const { hidden, locked, children } = element;
  const holding = !!children?.length;
  const part = !!element.instance || original !== undefined;
  return (
    <div className={`layer${covered ? " covered" : part ? " part" : ""}${target ? " target" : ""}`} data-id={id}>
      <button type="button" className="row" aria-current={current} style={{ paddingLeft: 12 + left, paddingRight: 12 + (Number(hidden) + Number(locked)) * 20 }}>
        {holding ? <LayerIcon path={opened ? OPENED : CLOSED} /> : <KindIcon element={element} />}
        <span className="name">{name}</span>
      </button>
      {holding && <button type="button" className="toggle" data-toggle="" aria-label={`${name}の中`} aria-expanded={opened} style={{ left }} />}
      {(hidden || locked) && (
        <span className="marks">
          {hidden && (
            <button type="button" data-fix="show" disabled={fix !== "show"} aria-label={`${name}を表示する`}>
              <LayerIcon path={HIDDEN} />
            </button>
          )}
          {locked && (
            <button type="button" data-fix="unlock" disabled={fix !== "unlock"} aria-label={`${name}のロックを解除`}>
              <LayerIcon path={LOCKED} />
            </button>
          )}
        </span>
      )}
    </div>
  );
});

type LayerListProps = {
  layers: Layers;
  selected: string[];
  covered: boolean;
  onSelect: (ids: string[]) => void;
  onMenu: (ids: string[], x: number, y: number) => void;
  onPlace: (ids: string[], to: Drop) => void;
  onFix: (id: string, fix: Fix) => void;
};

export function LayerList({ layers, selected, covered, onSelect, onMenu, onPlace, onFix }: LayerListProps) {
  const list = useRef<HTMLElement>(null);
  const dragged = useRef(false);
  const pressedOn = useRef<HTMLElement>(undefined);
  const cursor = useRef(0);
  const carry = useRef<ReturnType<typeof grab>>(undefined);
  const [ghost, setGhost] = useState<Box>();
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [revealed, setRevealed] = useState<{ selected?: string[]; ancestors: string }>({ ancestors: "" });
  const [pressed, setPressed] = useState<RowPress>();

  const above = useMemo(() => ancestorsOf(layers, selected), [layers, selected]);
  const ancestors = above.join();
  if (revealed.selected !== selected || revealed.ancestors !== ancestors) {
    setRevealed({ selected, ancestors });
    setOpened(opening(opened, above, !!pressed?.moved));
  }
  const rows = useMemo(() => rowsOf(layers, opened), [layers, opened]);
  const press = dragOn(pressed, rows, covered);
  if (press !== pressed) setPressed(press);
  const moving = !!press?.moved;
  const chosen = useMemo(() => new Set(marked(layers, selected)), [layers, selected]);
  const drop = moving ? dropAt(layers, rows, opened, press.ids, press.at) : undefined;

  useLayoutEffect(() => {
    if (moving) return;
    const row = rows.findIndex(({ id }) => id === selected.at(-1));
    list.current!.children[row]?.scrollIntoView({ block: "nearest" });
  }, [selected, ancestors]);

  useEffect(() => {
    if (!moving) return;
    let frame = requestAnimationFrame(function scroll() {
      list.current!.scrollTop += scrollStep(list.current!.getBoundingClientRect(), cursor.current);
      frame = requestAnimationFrame(scroll);
    });
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPressed(undefined);
    };
    window.addEventListener("keydown", cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancel);
    };
  }, [moving]);

  const idOf = (target: HTMLElement | null | undefined) => target?.closest<HTMLElement>("[data-id]")?.dataset.id;
  const takePressedOn = () => {
    const target = pressedOn.current;
    pressedOn.current = undefined;
    return target;
  };
  const heightOf = (y: number) => heightIn(list.current!.getBoundingClientRect(), list.current!.scrollTop, y);

  const start = (event: PointerEvent) => {
    dragged.current = false;
    const target = event.target as HTMLElement;
    pressedOn.current = target;
    window.addEventListener("pointerup", (up) => list.current?.contains(up.target as Node) || takePressedOn(), { once: true });
    const layer = layers.get(idOf(target) ?? "");
    if (event.button !== 0 || event.ctrlKey || !layer || layer.fixed || !target.closest(".row")) return;
    cursor.current = event.clientY;
    const ids = picked(layers, selected, layer.id, event.shiftKey);
    const { left, top, width } = list.current!.children[rows.indexOf(layer)]!.getBoundingClientRect();
    carry.current = grab({ left, top, width }, event);
    setPressed({ id: layer.id, ids, from: event.clientY, at: heightOf(event.clientY), moved: false, rows });
  };
  const follow = ({ clientY }: PointerEvent) => {
    const next = press && pulled(press, clientY, heightOf(clientY));
    if (next?.moved && !press!.moved) {
      dragged.current = true;
      onSelect(next.ids);
    }
    return next;
  };
  const move = (event: PointerEvent) => {
    const next = follow(event);
    if (!next) return;
    cursor.current = event.clientY;
    if (next.moved && !moving) list.current!.setPointerCapture(event.pointerId);
    setPressed(next);
    setGhost(carry.current!(event));
  };
  const cancel = () => {
    takePressedOn();
    setPressed(undefined);
  };
  const finish = (event: PointerEvent) => {
    setPressed(undefined);
    const next = follow(event);
    const to = next?.moved && dropAt(layers, rows, opened, next.ids, next.at);
    if (to) onPlace(next.ids, to);
  };
  const click = (event: MouseEvent) => {
    const button = (event.target as HTMLElement).closest("button");
    const layer = layers.get(clickedRow({ pressed: idOf(takePressedOn()?.closest<HTMLElement>(".row")), under: idOf(button) }) ?? "");
    if (endsDrag(dragged.current, event) || !layer) return;
    const { id, fixed, fix } = layer;
    if (button?.dataset.toggle !== undefined) {
      setOpened((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    } else if (button?.dataset.fix) {
      if (fix) onFix(id, fix);
    } else if (!fixed) onSelect(event.shiftKey ? toggled(selected, id) : [id]);
  };

  return (
    <>
      <nav
        className="layer-rows"
        aria-label="レイヤー"
        ref={list}
        {...dragHandlers({ start, move, finish, cancel })}
        onScroll={() => setPressed((now) => now && { ...now, at: heightOf(cursor.current) })}
        onClick={click}
        onContextMenu={(event) => {
          event.preventDefault();
          const layer = layers.get(menuRow({ pressed: idOf(takePressedOn()), under: idOf(event.target as HTMLElement) }) ?? "");
          if (layer && !press) onMenu(layer.fixed ? [layer.id] : picked(layers, selected, layer.id, false), event.clientX, event.clientY);
        }}
      >
        {rows.map((layer, index) => (
          <Row
            key={layer.id}
            layer={layer}
            opened={opened.has(layer.id)}
            current={chosen.has(layer.id)}
            target={!!drop?.inside && drop.row === index}
          />
        ))}
        {drop && !drop.inside && <div className="drop-line" style={{ top: lineIn(list.current!.clientHeight, list.current!.scrollTop, drop.row), left: 12 + drop.depth * INDENT }} />}
      </nav>
      {moving && ghost && (
        <Ghost at={ghost}>
          <Row layer={heldRow(layers, press)} opened={opened.has(press.id)} current target={false} />
        </Ghost>
      )}
    </>
  );
}
