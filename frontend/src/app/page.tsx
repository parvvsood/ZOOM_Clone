import { Video } from "lucide-react";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-slate-50 px-6 py-16 text-slate-900">
      <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0E71EB] text-white">
          <Video className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Zoom Clone</h1>
        <p className="text-sm text-slate-600">
          Frontend and backend scaffolding is initialized. Dashboard UI and
          meeting workflows are coming in the next milestone issues.
        </p>
      </div>
    </main>
  );
}
