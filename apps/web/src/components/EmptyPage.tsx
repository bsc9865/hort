export function EmptyPage({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted">
        {text}
      </p>
    </div>
  );
}
