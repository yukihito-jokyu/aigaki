export function InstanceFields({ onDetach }: { onDetach: () => void }) {
  return (
    <section>
      <button type="button" className="button quiet" onClick={onDetach}>
        連動を解除
      </button>
      <p>
        中身を変えるには、連動を解除します。
        <br />
        ふつうのグループに戻ります。
      </p>
    </section>
  );
}
