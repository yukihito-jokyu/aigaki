import { type PointerEvent, useEffect, useRef, useState } from "react";
import { ComponentIcon } from "../../files/icons.tsx";
import { onEscape } from "../canvas/escape.ts";
import { dragHandlers } from "../tools/drag.ts";
import { type Component, type ComponentDrag, dragBy, dragOn, placesLabel } from "./components.ts";
import { Ghost } from "./Ghost.tsx";
import { type Box, grab } from "./grab.ts";
import { clickOpens } from "./pages.ts";

type ComponentListProps = {
  components: Component[];
  selected: string[];
  covered: boolean;
  onShow: (original: string) => void;
  onDrop: (id: string, at: { clientX: number; clientY: number }) => void;
};

function Row({ component: { name, places } }: { component: Component }) {
  return (
    <>
      <ComponentIcon />
      <span className="name">{name}</span>
      <span className="places">{placesLabel(places)}</span>
    </>
  );
}

export function ComponentList({ components, selected, covered, onShow, onDrop }: ComponentListProps) {
  const dragged = useRef(false);
  const carry = useRef<ReturnType<typeof grab>>(undefined);
  const [ghost, setGhost] = useState<Box>();
  const [pressed, setPressed] = useState<ComponentDrag>();
  const drag = dragOn(pressed, components, covered);
  if (drag !== pressed) setPressed(drag);
  const moving = !!drag?.moved;
  useEffect(() => onEscape(moving, window, () => setPressed(undefined), true), [moving]);

  const start = (event: PointerEvent<HTMLElement>, id: string) => {
    dragged.current = false;
    if (event.button !== 0 || event.ctrlKey) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    carry.current = grab(event.currentTarget.getBoundingClientRect(), event);
    setPressed({ id, from: { clientX: event.clientX, clientY: event.clientY }, moved: false });
  };
  const follow = (event: PointerEvent) => {
    const next = dragBy(drag, event);
    if (next?.moved) dragged.current = true;
    return next;
  };
  const move = (event: PointerEvent) => {
    const next = follow(event);
    setPressed(next);
    setGhost(next && carry.current!(event));
  };
  const finish = (event: PointerEvent) => {
    setPressed(undefined);
    const next = follow(event);
    if (next) onDrop(next.id, event);
  };

  return (
    <>
      <nav className="layer-rows" aria-label="共通部品">
        <section>
          <div className="project">共通部品</div>
          {components.map((component) => (
            <button
              key={component.id}
              type="button"
              className="row component"
              aria-current={component.originals.some(({ root }) => selected.includes(root))}
              {...dragHandlers({ start: (event) => start(event, component.id), move, finish, cancel: () => setPressed(undefined) })}
              onClick={(event) => {
                if (clickOpens(event.detail, dragged.current)) onShow(component.originals[0]!.root);
              }}
            >
              <Row component={component} />
            </button>
          ))}
          <p>{components.length > 0 ? "ドラッグすると、画面に置けます。押すと、原本を表示します。" : "グループを右クリックして、「共通部品に登録」を選ぶと、ここに並びます。"}</p>
        </section>
      </nav>
      {moving && ghost && (
        <Ghost at={ghost}>
          <div className="row component">
            <Row component={components.find(({ id }) => id === drag.id)!} />
          </div>
        </Ghost>
      )}
    </>
  );
}
