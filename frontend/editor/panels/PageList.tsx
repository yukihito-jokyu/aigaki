import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PlusIcon } from "../../files/icons.tsx";
import { Menu } from "../../files/Menu.tsx";
import type { Page } from "../../render/document.ts";
import { Ghost } from "./Ghost.tsx";
import { type Box, grab } from "./grab.ts";
import { allowed, clickOpens, dragHeld, dragOn, dragTo, type PageDrag, pressPage } from "./pages.ts";
import { scrollStep } from "./scroll.ts";

const MENU_HEIGHT = 207;

type PageListProps = {
  pages: Page[];
  shown?: Page;
  covered: boolean;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onRename: (page: Page) => void;
  onDuplicate: (id: string) => void;
  onMove: (id: string, by: number) => void;
  onDelete: (id: string) => void;
};

export function PageList({ pages, shown, covered, onOpen, onAdd, onRename, onDuplicate, onMove, onDelete }: PageListProps) {
  const [menu, setMenu] = useState<{ page: Page; x: number; y: number }>();
  const shownRow = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    shownRow.current?.scrollIntoView({ block: "nearest" });
  }, [shown?.id]);

  const sidebar = useRef<HTMLElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cursor = useRef(0);
  const dragged = useRef(false);
  const carry = useRef<ReturnType<typeof grab>>(undefined);
  const [ghost, setGhost] = useState<Box>();
  const [pressed, setPressed] = useState<PageDrag>();
  const drag = dragOn(pressed, pages, covered);
  if (drag !== pressed) setPressed(drag);
  const moving = !!drag?.moved;

  const follow = (now: PageDrag) => {
    const rows = [...list.current!.querySelectorAll<HTMLElement>(".row")];
    const spans = rows.map(({ offsetTop, offsetHeight }) => ({ top: offsetTop, bottom: offsetTop + offsetHeight }));
    const next = dragTo(now, spans, cursor.current, list.current!.getBoundingClientRect().top);
    if (next.moved) dragged.current = true;
    return next;
  };
  const start = (event: PointerEvent<HTMLElement>, id: string) => {
    dragged.current = false;
    if (event.button !== 0 || event.ctrlKey) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    carry.current = grab(event.currentTarget.getBoundingClientRect(), event);
    setPressed(pressPage(pages, id, event.clientY));
  };
  const move = (event: PointerEvent) => {
    cursor.current = event.clientY;
    if (event.buttons === 0) dragged.current = false;
    const held = dragHeld(drag, event.buttons);
    setPressed(held && follow(held));
    setGhost(held && carry.current!(event));
  };
  const finish = (event: PointerEvent) => {
    cursor.current = event.clientY;
    setPressed(undefined);
    const drop = drag && follow(drag).drop;
    if (drop) onMove(drag.id, drop.by);
  };

  useEffect(() => {
    if (!moving) return;
    let frame = requestAnimationFrame(function scroll() {
      const { bottom } = sidebar.current!.getBoundingClientRect();
      const { bottom: top } = heading.current!.getBoundingClientRect();
      sidebar.current!.scrollTop += scrollStep({ top, bottom }, cursor.current);
      frame = requestAnimationFrame(scroll);
    });
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPressed(undefined);
    };
    window.addEventListener("keydown", cancel, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancel, true);
    };
  }, [moving]);

  const can = allowed(pages, menu?.page.id ?? "");
  return (
    <nav
      className="sidebar pages"
      aria-label="ページ"
      ref={sidebar}
      onScroll={() => {
        if (moving) setPressed(follow(drag!));
      }}
    >
      <section>
        <div className="project" ref={heading}>
          ページ
          <button type="button" className="icon" aria-label="ページを追加" onClick={onAdd}>
            <PlusIcon size={16} />
          </button>
        </div>
        <div className="page-rows" ref={list}>
          {pages.map((page) => (
            <button
              key={page.id}
              ref={page.id === shown?.id ? shownRow : undefined}
              type="button"
              className="row"
              aria-current={page.id === shown?.id}
              onPointerDown={(event) => start(event, page.id)}
              onPointerMove={move}
              onPointerUp={finish}
              onPointerCancel={() => setPressed(undefined)}
              onClick={(event) => {
                if (clickOpens(event.detail, dragged.current)) onOpen(page.id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                if (!drag) setMenu({ page, x: event.clientX, y: event.clientY });
              }}
            >
              {page.name}
            </button>
          ))}
          {drag?.drop && <div className="drop-line" style={{ top: drag.drop.line }} />}
        </div>
      </section>
      {drag?.moved && ghost && (
        <Ghost at={ghost}>
          <div className="row" aria-current={drag.id === shown?.id}>
            {pages.find(({ id }) => id === drag.id)!.name}
          </div>
        </Ghost>
      )}
      {menu && (
        <Menu
          style={{ position: "fixed", top: `min(${menu.y}px, calc(100vh - ${MENU_HEIGHT}px))`, left: menu.x }}
          onClose={() => setMenu(undefined)}
        >
          <button type="button" className="row" onClick={() => onRename(menu.page)}>
            名前を変える
          </button>
          <button type="button" className="row" onClick={() => onDuplicate(menu.page.id)}>
            複製
          </button>
          <button type="button" className="row" disabled={!can.up} onClick={() => onMove(menu.page.id, -1)}>
            上へ移す
          </button>
          <button type="button" className="row" disabled={!can.down} onClick={() => onMove(menu.page.id, 1)}>
            下へ移す
          </button>
          <hr />
          <button type="button" className="row" disabled={!can.remove} onClick={() => onDelete(menu.page.id)}>
            削除
          </button>
        </Menu>
      )}
    </nav>
  );
}
