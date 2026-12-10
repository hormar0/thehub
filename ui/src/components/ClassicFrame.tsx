
// Embeds a module of the classic (PR #1) app inside the new shell, so every function is available in the new UI.
export default function ClassicFrame({ view }: { view: string }) {
  return (
    <iframe
      title={view}
      src={`/classic/?view=${view}`}
      className="h-[calc(100vh-140px)] w-full rounded-xl border border-slate-200 bg-white shadow-sm"
    />
  );
}
