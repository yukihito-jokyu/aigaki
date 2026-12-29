import type { Component } from "./components.ts";

export function OriginalBar({ name, places, onDone }: Pick<Component, "name" | "places"> & { onDone: () => void }) {
  return (
    <section className="original-bar" aria-label="原本の編集">
      <p>
        <b>原本を編集中：{name}</b>
        <span>{places === 0 ? "まだ、どこにも置いていません" : `変えると、使っている${places}か所に反映されます`}</span>
      </p>
      <button type="button" className="button" onClick={onDone}>
        原本の編集を終える
      </button>
    </section>
  );
}
