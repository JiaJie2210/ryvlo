// Shared helpers for source-sync transactions. All linking respects CLAUDE.md
// #4: sync only ever gains/loses client_id/contact_id links on unambiguous
// match; it never edits source-of-truth fields.

/** Unix seconds → ISO UTC, or null. */
export function unixToIso(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined) return null;
  return new Date(sec * 1000).toISOString();
}

/** Unix ms → ISO UTC, or null. */
export function unixMsToIso(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined) return null;
  return new Date(ms).toISOString();
}
