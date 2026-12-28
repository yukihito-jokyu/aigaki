export type Original = { name: string; onEdit: () => void };

export function OriginalField({ name, onEdit }: Original) {
  return (
    <section>
      <div className="section-head">
        <h2>{name}</h2>
        <button type="button" className="button quiet" onClick={onEdit}>
          原本を編集
        </button>
      </div>
    </section>
  );
}

export function DetachField({ onDetach }: { onDetach: () => void }) {
  return (
    <section>
      <button type="button" className="button quiet" onClick={onDetach}>
        連動を解除
      </button>
      <p>解除すると、原本を変えても変わりません。</p>
    </section>
  );
}
