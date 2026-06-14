"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";

/** Ops empty state → routes to the setup flow. */
export function OpsEmpty() {
  const router = useRouter();
  return (
    <EmptyState
      title="No services connected yet"
      description="Connect Stripe, Calendly, Vercel and Sentry so Ryvlo can watch your ops health wall."
      actionLabel="Set up connectors"
      onAction={() => router.push("/setup")}
    />
  );
}
