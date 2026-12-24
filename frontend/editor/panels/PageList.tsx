import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon } from "../../files/icons.tsx";
import { Menu } from "../../files/Menu.tsx";
import type { Page } from "../../render/document.ts";
import { allowed } from "./pages.ts";

const MENU_HEIGHT = 207;

type PageListProps = {
  pages: Page[];
  shown?: Page;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onRename: (page: Page) => void;
  onDuplicate: (id: string) => void;
  onMove: (id: string, by: number) => void;
  onDelete: (id: string) => void;
};

export function PageList({ pages, shown, onOpen, onAdd, onRename, onDuplicate, onMove, onDelete }: PageListProps) {
  const [menu, setMenu] = useState<{ page: Page; x: number; y: number }>();
  const shownRow = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    shownRow.current?.scrollIntoView({ block: "nearest" });
  }, [shown?.id]);
  const can = allowed(pages, menu?.page.id ?? "");
  return (
    <nav className="sidebar pages" aria-label="ページ">
      <section>
        <div className="project">
          ページ
          <button type="button" className="icon" aria-label="ページを追加" onClick={onAdd}>
            <PlusIcon size={16} />
          </button>
        </div>
        {pages.map((page) => (
          <button
            key={page.id}
            ref={page.id === shown?.id ? shownRow : undefined}
            type="button"
            className="row"
            aria-current={page.id === shown?.id}
            onClick={() => onOpen(page.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ page, x: event.clientX, y: event.clientY });
            }}
          >
            {page.name}
          </button>
        ))}
      </section>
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
