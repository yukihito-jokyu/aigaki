import type { ReactNode } from "react";
import { PlusIcon } from "../../files/icons.tsx";
import type { Color } from "../../render/document.ts";
import { hexOf } from "./values.ts";
import type { Listed, Variables } from "./variables.ts";

type VariableListProps = Variables & { shown?: string; onShow: (id: string) => void; onAdd: (kind: keyof Variables) => void };

export function VariableList({ colors, numbers, shown, onShow, onAdd }: VariableListProps) {
  const section = <T extends Color | number>(title: string, kind: keyof Variables, variables: Listed<T>[], row: (variable: Listed<T>) => ReactNode) => (
    <section>
      <div className="project">
        {title}
        <button type="button" className="icon" aria-label={`${title}の変数を追加`} onClick={() => onAdd(kind)}>
          <PlusIcon size={16} />
        </button>
      </div>
      {variables.map((variable) => (
        <button key={variable.id} type="button" className="row variable" aria-current={variable.id === shown} onClick={() => onShow(variable.id)}>
          {row(variable)}
        </button>
      ))}
    </section>
  );
  return (
    <nav className="layer-rows" aria-label="変数">
      {section("色", "colors", colors, ({ name, value }) => (
        <>
          <span className="swatch" style={{ background: hexOf(value) }} />
          <span className="name">{name}</span>
        </>
      ))}
      {section("数値", "numbers", numbers, ({ name, value }) => (
        <>
          <span className="name">{name}</span>
          <span className="places">{value}</span>
        </>
      ))}
      {colors.length + numbers.length === 0 && <p>「＋」を押すと、色か数値に名前を付けて、いくつもの要素で使えます。</p>}
    </nav>
  );
}
