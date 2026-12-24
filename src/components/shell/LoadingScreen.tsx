/** Placeholder shapes shown while saved data is read. */
export function LoadingScreen() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading your data</span>
      {[132, 176, 220].map((height) => (
        <div
          key={height}
          style={{ height }}
          className="rounded-2xl bg-[var(--apple-fill-subtle)] motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
