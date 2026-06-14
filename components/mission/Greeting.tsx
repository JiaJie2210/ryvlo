"use client";

/**
 * Mission Control greeting — local-time aware. Renders client-side so the
 * "Good morning/afternoon/evening" line and the date track the user's clock
 * (no SSR/UTC drift). Design 06 §2.2 row 1.
 */

import { useEffect, useState } from "react";

function partOfDay(h: number): string {
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function Greeting({ name = "Jie" }: { name?: string }) {
  // Defer the time-dependent copy to the client to avoid hydration mismatch.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const greeting = now ? partOfDay(now.getHours()) : "Welcome";
  const date = (now ?? new Date()).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="flex flex-col gap-1">
      <h1 className="font-display text-[28px] font-black tracking-tight text-ink">
        {greeting}, {name}
      </h1>
      <p className="font-sans text-[13px] text-ink-soft" suppressHydrationWarning>
        {date}
      </p>
    </div>
  );
}
