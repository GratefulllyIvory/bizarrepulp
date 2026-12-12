"use client";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold text-white">The press could not be read.</h1>
      <p className="text-sm text-muted">{error.message}</p>
      <button type="button" onClick={reset} className="rounded-md bg-steam px-4 py-2 text-sm font-semibold text-header">
        Try again
      </button>
    </div>
  );
}
