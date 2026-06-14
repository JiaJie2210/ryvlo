/**
 * Ryvlo — the clay-blob mascot. Layered inline SVG, CSS-driven states.
 * Design: docs/design/06-ui-clay-design.md §3.
 * `idle` and `off` are fully implemented; `thinking` / `acting` / `alert`
 * currently render the idle face (full FX land next phase) but the prop
 * union is final.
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
`;

export function Ryvlo({ state = "idle", size = 56, className }: RyvloProps) {
  const off = state === "off";
  // thinking / acting / alert map to idle visuals for now (prop union final).
  const bodyFill = off ? "url(#ryvloGradOff)" : "url(#ryvloGrad)";
  const antennaColor = off ? "#AFAACA" : "#B3A1FF";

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
      </defs>

      {/* #shadow — desk contact shadow, breathes opposite the bob */}
      <ellipse
        id="shadow"
        cx="60"
        cy="109"
        rx="32"
        ry="6"
        fill="rgba(76,66,128,0.18)"
        style={{ filter: "blur(6px)" }}
        className={off ? undefined : "ryvloM-shadow"}
      />

      <g id="ryvlo-body-group" className={off ? undefined : "ryvloM-bob"}>
        {/* #body — superellipse toy droplet ~100×88 */}
        <path
          id="body"
          d="M 10 62 C 10 32, 30 18, 60 18 C 90 18, 110 32, 110 62 C 110 90, 90 106, 60 106 C 30 106, 10 90, 10 62 Z"
          fill={bodyFill}
        />
        {/* clay sheen — blurred white ellipse, top-left */}
        <ellipse
          cx="42"
          cy="38"
          rx="20"
          ry="12"
          fill="#FFFFFF"
          opacity="0.4"
          style={{ filter: "blur(7px)" }}
        />

        {/* #antenna — 3px stem + 8px ball (ryvlo-300) */}
        <g id="antenna">
          <line x1="60" y1="20" x2="60" y2="10" stroke={antennaColor} strokeWidth="3" strokeLinecap="round" />
          <circle cx="60" cy="8" r="4" fill={antennaColor} />
        </g>

        {/* #eyes — vertical capsules 8×18; off = closed 2px lines */}
        <g id="eyes">
          {off ? (
            <>
              <rect x="40" y="54" width="10" height="2.5" rx="1.25" fill="#FFFFFF" />
              <rect x="70" y="54" width="10" height="2.5" rx="1.25" fill="#FFFFFF" />
            </>
          ) : (
            <>
              <rect x="41" y="46" width="8" height="18" rx="4" fill="#FFFFFF" className="ryvloM-blink" />
              <rect x="71" y="46" width="8" height="18" rx="4" fill="#FFFFFF" className="ryvloM-blink" />
            </>
          )}
        </g>

        {/* #mouth — white 3px stroke, morphed per state */}
        <path
          id="mouth"
          d={off ? "M 56 84 L 64 84" : "M 52 84 Q 60 90 68 84"}
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      </g>

      {/* #fx — off: one floating z glyph fading up every 3s */}
      {off && (
        <text
          x="88"
          y="34"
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
