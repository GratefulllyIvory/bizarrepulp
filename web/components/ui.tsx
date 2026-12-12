export function Card({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-line/80 bg-panel text-body">
      <header className="border-b border-white/5 px-4 py-3">
        <p className="text-[11px] font-medium tracking-wide text-muted uppercase">{kicker}</p>
      </header>
      <div className="space-y-4 px-4 py-4">
        {title ? <h2 className="text-xl font-semibold text-white">{title}</h2> : null}
        {children}
      </div>
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-medium tracking-wide text-muted uppercase">{label}</span>
      {children}
    </label>
  );
}

export const fieldClass =
  "w-full rounded-md border border-line bg-panel-2 px-3 py-2 font-mono text-sm text-white placeholder:text-muted/70";

export function Result({ value }: { value: { ok: boolean; title: string; lines: string[] } | null }) {
  if (!value) return null;
  return (
    <div className={`rounded-md border px-4 py-3 ${value.ok ? "border-steam/40 bg-steam/10" : "border-pink/40 bg-pink/10"}`}>
      <p className="text-base font-semibold text-white">{value.title}</p>
      {value.lines.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm leading-relaxed text-body">
          {value.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export async function ask(body: unknown) {
  const response = await fetch("/api/quote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as { ok: boolean; title: string; lines: string[] };
}

export function btnPrimary(extra = "") {
  return `rounded-md bg-steam px-4 py-2 text-sm font-semibold text-header disabled:opacity-40 ${extra}`;
}

export function btnGhost(extra = "") {
  return `rounded-md border border-line bg-transparent px-4 py-2 text-sm text-body disabled:opacity-40 ${extra}`;
}
