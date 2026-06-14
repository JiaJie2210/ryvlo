// Ops — the health wall. Server component: reads SQLite directly (no HTTP hop).
// Header GaugeRing (healthy / total ENABLED connectors) + kill-switch echo,
// then service tiles (failing-first), a deployments tile, and a Sentry tile.
// Design canon: docs/design/06 §2.4 · critique 07 #12 (no direct user acks).

import {
  serviceTiles,
  opsAggregate,
  recentDeployments,
  topUnresolvedIssues,
} from "@/components/ops/data";
import { OpsHeader } from "@/components/ops/OpsHeader";
import { ServiceTile } from "@/components/ops/ServiceTile";
import { DeploymentsTile } from "@/components/ops/DeploymentsTile";
import { SentryTile } from "@/components/ops/SentryTile";
import { OpsEmpty } from "@/components/ops/OpsEmpty";

export const dynamic = "force-dynamic";

export default function OpsPage() {
  const tiles = serviceTiles();
  const { healthy, total } = opsAggregate(tiles);
  const anyConfigured = tiles.some((t) => !t.unconfigured);

  const deployments = recentDeployments(5);
  const issues = topUnresolvedIssues(5);

  return (
    <div className="flex flex-col gap-6">
      <OpsHeader healthy={healthy} total={total} />

      {!anyConfigured ? (
        <OpsEmpty />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {tiles.map((tile) => (
              <ServiceTile key={tile.source} tile={tile} />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <DeploymentsTile deployments={deployments} />
            <SentryTile issues={issues} />
          </div>
        </>
      )}
    </div>
  );
}
