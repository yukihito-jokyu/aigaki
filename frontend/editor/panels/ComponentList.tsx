import { type PointerEvent, useEffect, useRef, useState } from "react";
import { ComponentIcon } from "../../files/icons.tsx";
import { onEscape } from "../canvas/escape.ts";
import { type Component, type ComponentDrag, dragBy, dragOn, placesLabel } from "./components.ts";
import { Ghost } from "./Ghost.tsx";
import { type Box, grab } from "./grab.ts";

type ComponentListProps = {
  components: Component[];
  covered: boolean;
  onDrop: (id: string, at: { clientX: number; clientY: number }) => void;
};

function Row({ component: { name, places } }: { component: Component }) {
  return (
    <>
      <ComponentIcon />
      {name}
      <span className="places">{placesLabel(places)}</span>
    </>
  );
}

export function ComponentList({ components, covered, onDrop }: ComponentListProps) {
  const carry = useRef<ReturnType<typeof grab>>(undefined);
  const [ghost, setGhost] = useState<Box>();
  const [pressed, setPressed] = useState<ComponentDrag>();
  const drag = dragOn(pressed, components, covered);
  if (drag !== pressed) setPressed(drag);
  const moving = !!drag?.moved;
  useEffect(() => onEscape(moving, window, () => setPressed(undefined), true), [moving]);

  const start = (event: PointerEvent<HTMLElement>, id: string) => {
    if (event.button !== 0 || event.ctrlKey) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    carry.current = grab(event.currentTarget.getBoundingClientRect(), event);
    setPressed({ id, from: { clientX: event.clientX, clientY: event.clientY }, moved: false });
  };
  const move = (event: PointerEvent) => {
    const next = dragBy(drag, event);
    setPressed(next);
    setGhost(next && carry.current!(event));
  };
  const finish = (event: PointerEvent) => {
    setPressed(undefined);
    if (drag && dragBy(drag, { buttons: 1, clientX: event.clientX, clientY: event.clientY })!.moved) onDrop(drag.id, event);
  };

  return (
    <>
      <nav className="layer-rows" aria-label="共通部品">
        <section>
          <div className="project">共通部品</div>
          {components.map((component) => (
            <div
              key={component.id}
              className="row component"
              onPointerDown={(event) => start(event, component.id)}
              onPointerMove={move}
              onPointerUp={finish}
              onPointerCancel={() => setPressed(undefined)}
            >
              <Row component={component} />
            </div>
          ))}
          <p>{components.length > 0 ? "ドラッグすると、画面に置けます。" : "グループを右クリックして、「共通部品に登録」を選ぶと、ここに並びます。"}</p>
        </section>
      </nav>
      {moving && ghost && (
        <Ghost at={ghost}>
          <div className="row">
            <Row component={components.find(({ id }) => id === drag.id)!} />
          </div>
        </Ghost>
      )}
    </>
  );
}
