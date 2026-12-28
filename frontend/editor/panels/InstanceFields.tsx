export function InstanceFields({ onDetach }: { onDetach: () => void }) {
  return (
    <section>
      <button type="button" className="button quiet" onClick={onDetach}>
        連動を解除
      </button>
      <p>解除すると、原本を変えても変わりません。</p>
    </section>
  );
}
