// Next.js instrumentation hook — runs once per server process at startup.
// Starts the Lane A sync scheduler (guarded by globalThis.__ryvloScheduler so
// dev HMR double-imports don't double-start; the 30s interval only runs when
// RYVLO_SCHEDULER==='1', otherwise just the boot sweep happens). Node runtime
// only — never the edge runtime.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startScheduler } = await import("@/lib/sync/engine");
  startScheduler();
}
