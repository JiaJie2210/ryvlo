/**
 * Ryvlo — the clay cute-apple mascot. Layered inline SVG, CSS-driven states.
 * Design: docs/design/06-ui-clay-design.md §3 (apple variant).
 * `idle` and `off` are fully implemented; `thinking` / `acting` / `alert`
 * currently render the idle face (full FX land next phase) but the prop
 * union is final. Exports (Ryvlo / RyvloState / RyvloSize) are unchanged so
 * every existing import keeps working.
 */

export type RyvloState = "idle" | "thinking" | "acting" | "alert" | "off";
export type RyvloSize = 28 | 40 | 56 | 96;

interface RyvloProps {
  state?: RyvloState;
  size?: RyvloSize;
  className?: string;
}

const MASCOT_CSS = `
.ryvloM-bob { animation: blob-bob 3.5s ease-in-out infinite; }
.ryvloM-blink { animation: blink 5s infinite; transform-box: fill-box; transform-origin: center; }
.ryvloM-shadow { animation: ryvloM-shadow 3.5s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes ryvloM-shadow {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(0.9); opacity: 0.7; }
}
.ryvloM-z { animation: ryvloM-z 3s ease-out infinite; }
@keyframes ryvloM-z {
  0% { opacity: 0; transform: translateY(4px); }
  25% { opacity: 0.9; }
  65% { opacity: 0; transform: translateY(-9px); }
  100% { opacity: 0; transform: translateY(-9px); }
}
.ryvloM-leaf { animation: ryvloM-leaf 4s ease-in-out infinite; transform-box: fill-box; transform-origin: 60px 22px; }
@keyframes ryvloM-leaf {
  0%, 100% { transform: rotate(0deg); }
  50% { transform: rotate(-7deg); }
}
`;

export function Ryvlo({ state = "idle", size = 56, className }: RyvloProps) {
  const off = state === "off";
  // thinking / acting / alert map to idle visuals for now (prop union final).
  const bodyFill = off ? "url(#ryvloGradOff)" : "url(#ryvloGrad)";
  const leafFill = off ? "#BFC4BC" : "url(#ryvloLeaf)";
  const stemColor = off ? "#A7A3B8" : "#7A5A3C";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={off ? "Ryvlo is asleep" : "Ryvlo"}
      className={className}
    >
      <style>{MASCOT_CSS}</style>
      <defs>
        {/* body gradient ≈ linear-gradient(165deg, #9D85FF 0%, #7C5CFF 55%, #6847E8 100%) */}
        <linearGradient id="ryvloGrad" x1="0.37" y1="0" x2="0.63" y2="1">
          <stop offset="0%" stopColor="#9D85FF" />
          <stop offset="55%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#6847E8" />
        </linearGradient>
        {/* off / asleep: grayscale clay */}
        <linearGradient id="ryvloGradOff" x1="0.37" y1="0" x2="0.63" y2="1">
          <stop offset="0%" stopColor="#C9C5DC" />
          <stop offset="100%" stopColor="#AFAACA" />
        </linearGradient>
        {/* leaf gradient — fresh clay green */}
        <linearGradient id="ryvloLeaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5BD68C" />
          <stop offset="100%" stopColor="#2BBE6E" />
        </linearGradient>
      </defs>

      {/* #shadow — desk contact shadow, breathes opposite the bob */}
      <ellipse
        id="shadow"
        cx="60"
        cy="110"
        rx="30"
        ry="6"
        fill="rgba(76,66,128,0.18)"
        style={{ filter: "blur(6px)" }}
        className={off ? undefined : "ryvloM-shadow"}
      />

      <g id="ryvlo-body-group" className={off ? undefined : "ryvloM-bob"}>
        {/* #stem + #leaf — apple top */}
        <path
          id="stem"
          d="M 60 30 C 59 24, 60 20, 61 16"
          stroke={stemColor}
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        <g className={off ? undefined : "ryvloM-leaf"}>
          <path
            id="leaf"
            d="M 62 22 C 70 10, 86 10, 92 16 C 86 28, 70 30, 62 22 Z"
            fill={leafFill}
          />
          {/* leaf vein */}
          <path d="M 66 21 C 74 18, 82 17, 88 17" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.5" fill="none" />
        </g>

        {/* #body — cute apple silhouette with a top dimple and two lobes */}
        <path
          id="body"
          d="M 60 38
             C 54 28, 44 24, 36 26
             C 22 30, 15 44, 17 60
             C 18 78, 28 98, 42 103
             C 50 107, 56 104, 60 102
             C 64 104, 70 107, 78 103
             C 92 98, 102 78, 103 60
             C 105 44, 98 30, 84 26
             C 76 24, 66 28, 60 38 Z"
          fill={bodyFill}
        />
        {/* clay sheen — blurred white ellipse, top-left */}
        <ellipse
          cx="40"
          cy="48"
          rx="18"
          ry="11"
          fill="#FFFFFF"
          opacity="0.38"
          style={{ filter: "blur(7px)" }}
        />

        {/* blush cheeks — cute, hidden when asleep */}
        {!off && (
          <>
            <ellipse cx="33" cy="74" rx="7" ry="5" fill="#FF7A68" opacity="0.32" />
            <ellipse cx="87" cy="74" rx="7" ry="5" fill="#FF7A68" opacity="0.32" />
          </>
        )}

        {/* #eyes — vertical capsules 8×18; off = closed 2px lines */}
        <g id="eyes">
          {off ? (
            <>
              <rect x="40" y="64" width="10" height="2.5" rx="1.25" fill="#FFFFFF" />
              <rect x="70" y="64" width="10" height="2.5" rx="1.25" fill="#FFFFFF" />
            </>
          ) : (
            <>
              <rect x="41" y="56" width="8" height="18" rx="4" fill="#FFFFFF" className="ryvloM-blink" />
              <rect x="71" y="56" width="8" height="18" rx="4" fill="#FFFFFF" className="ryvloM-blink" />
            </>
          )}
        </g>

        {/* #mouth — white 3px stroke, morphed per state */}
        <path
          id="mouth"
          d={off ? "M 56 90 L 64 90" : "M 52 88 Q 60 95 68 88"}
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      </g>

      {/* #fx — off: one floating z glyph fading up every 3s */}
      {off && (
        <text
          x="90"
          y="40"
          fontSize="16"
          fontWeight="800"
          fill="#A7A3C2"
          fontFamily="var(--font-display)"
          className="ryvloM-z"
        >
          z
        </text>
      )}
    </svg>
  );
}
