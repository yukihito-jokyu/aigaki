import { Fragment } from "react";
import { Menu } from "../../files/Menu.tsx";
import type { Action } from "./layers.ts";

const SECTIONS: { action: Action; label: string; keys?: string }[][] = [
  [
    { action: "rename", label: "名前を変える" },
    { action: "duplicate", label: "複製", keys: "⌘D" },
    { action: "group", label: "グループにする", keys: "⌘G" },
    { action: "ungroup", label: "グループを解除", keys: "⇧⌘G" },
    { action: "register", label: "共通部品に登録" },
    { action: "detach", label: "連動を解除" },
  ],
  [
    { action: "forward", label: "手前へ" },
    { action: "backward", label: "背面へ" },
    { action: "hide", label: "隠す" },
    { action: "show", label: "表示する" },
    { action: "lock", label: "ロック" },
    { action: "unlock", label: "ロックを解除" },
  ],
  [{ action: "delete", label: "削除", keys: "delete" }],
];

type LayerMenuProps = { x: number; y: number; actions: Action[]; onAct: (action: Action) => void; onClose: () => void };

export function LayerMenu({ x, y, actions, onAct, onClose }: LayerMenuProps) {
  const sections = SECTIONS.map((items) => items.filter(({ action }) => actions.includes(action))).filter((items) => items.length > 0);
  const height = 14 + actions.length * 34 + (sections.length - 1) * 15;
  return (
    <div onContextMenu={(event) => event.preventDefault()}>
      <Menu
        style={{ position: "fixed", top: `min(${y}px, calc(100vh - ${height}px))`, left: `min(${x}px, calc(100vw - 208px))` }}
        onClose={onClose}
      >
        {sections.map((items, index) => (
          <Fragment key={items[0]!.action}>
            {index > 0 && <hr />}
            {items.map(({ action, label, keys }) => (
              <button key={action} type="button" className="row" onClick={() => onAct(action)}>
                {label}
                {keys && <span>{keys}</span>}
              </button>
            ))}
          </Fragment>
        ))}
      </Menu>
    </div>
  );
}
