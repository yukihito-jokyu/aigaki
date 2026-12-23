export function RefreshFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p className="refresh-failed" role="alert">
      {message}
      <button type="button" className="button" onClick={onRetry}>
        もう一度読み込む
      </button>
    </p>
  );
}
