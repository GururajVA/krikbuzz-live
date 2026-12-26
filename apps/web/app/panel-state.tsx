export function PanelSkeleton({ label = 'Loading', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="skeleton-list" role="status">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }, (_, index) => (
        <span className="skeleton-row" aria-hidden="true" key={index} />
      ))}
    </div>
  );
}

export function PanelError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="panel-error" role="alert">
      <p>{message}</p>
      <button type="button" className="button secondary" onClick={retry}>
        Retry
      </button>
    </div>
  );
}
