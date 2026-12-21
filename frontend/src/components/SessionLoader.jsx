import { Loader2 } from 'lucide-react';

export default function SessionLoader() {
  return (
    <div
      className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-3"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      <p className="text-sm text-slate-400">Loading LoopTalk...</p>
    </div>
  );
}
