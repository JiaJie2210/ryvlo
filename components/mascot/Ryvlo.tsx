/**
 * Ryvlo — the mascot: a cute violet clay slime. Gooey gel body with a flat
 * wobbling base, glossy shine, big cute eyes, blush, and a drip. Layered inline
 * SVG, CSS-driven states. Design: docs/design/06-ui-clay-design.md §3.
 *
 * States idle / thinking / acting / alert / off (idle + off fully realized; the
 * others tint/shift the face). Exports (Ryvlo / RyvloState / RyvloSize) are
 * unchanged so every import keeps working.
 */

export type RyvloState = "idle" | "thinking" | "acting" | "alert" | "off";
export type RyvloSize = 28 | 40 | 56 | 96;

interface RyvloProps {
  state?: RyvloState;
  size?: RyvloSize;
  className?: string;
}

const CSS = `
.slime-body { animation: slime-wobble 3.4s ease-in-out infinite; transform-box: fill-box; transform-origin: 60px 98px; }
.slime-body-fast { animation: slime-wobble 1.8s ease-in-out infinite; transform-box: fill-box; transform-origin: 60px 98px; }
@keyframes slime-wobble { 0%,100% { transform: scale(1,1); } 30% { transform: scale(1.06,0.94); } 60% { transform: scale(0.97,1.03); } }
.slime-shadow { animation: slime-shadow 3.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes slime-shadow { 0%,100% { transform: scaleX(1); opacity: .85; } 30% { transform: scaleX(1.08); opacity: .65; } }
.slime-blink { animation: slime-blink 5s infinite; transform-box: fill-box; transform-origin: center; }
@keyframes slime-blink { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }
.slime-drip { animation: slime-drip 4.5s ease-in infinite; }
@keyframes slime-drip { 0%,55% { opacity: 0; transform: translateY(0); } 62% { opacity: .9; } 85% { opacity: .9; transform: translateY(10px); } 100% { opacity: 0; transform: translateY(12px); } }
.slime-z { animation: ryvloM-z 3s ease-out infinite; }
@keyframes ryvloM-z { 0% { opacity: 0; transform: translateY(4px); } 25% { opacity: .9; } 65% { opacity: 0; transform: translateY(-9px); } 100% { opacity: 0; transform: translateY(-9px); } }
`;

export function Ryvlo({ state = "idle", size = 56, className }: RyvloProps) {
  const off = state === "off";
  const acting = state === "acting";
  const thinking = state === "thinking";
  const alert = state === "alert";

  const bodyFill = off ? "url(#slimeOff)" : alert ? "url(#slimeAlert)" : "url(#slimeBody)";
  const bodyClass = off ? undefined : acting || thinking ? "slime-body-fast" : "slime-body";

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
      <style>{CSS}</style>
      <defs>
        <linearGradient id="slimeBody" x1="0.3" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#A78BFF" />
          <stop offset="55%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#6340E0" />
        </linearGradient>
        <linearGradient id="slimeAlert" x1="0.3" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#FFC95C" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id="slimeOff" x1="0.3" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#C9C5DC" />
          <stop offset="100%" stopColor="#AFAACA" />
        </linearGradient>
      </defs>

      {/* puddle shadow */}
      <ellipse
        cx="60" cy="106" rx="38" ry="7"
        fill="rgba(76,66,128,0.18)"
        style={{ filter: "blur(5px)" }}
        className={off ? undefined : "slime-shadow"}
      />

      <g className={bodyClass}>
        {/* gooey slime body — wide wobbling base, domed top */}
        <path
          d="M 22 100
             C 9 100, 14 72, 20 54
             C 28 33, 43 24, 60 24
             C 77 24, 92 33, 100 54
             C 106 72, 111 100, 98 100
             C 90 100, 86 102, 78 100
             C 72 102, 66 100, 60 101
             C 52 102, 46 100, 40 101
             C 33 102, 30 100, 22 100 Z"
          fill={bodyFill}
        />
        {/* big gel shine, top-left */}
        <ellipse cx="40" cy="46" rx="16" ry="11" fill="#FFFFFF" opacity="0.42" style={{ filter: "blur(6px)" }} />
        <circle cx="34" cy="40" r="4" fill="#FFFFFF" opacity="0.85" />

        {/* blush */}
        {!off && (
          <>
            <ellipse cx="33" cy="74" rx="7" ry="4.5" fill="#FF7A68" opacity="0.34" />
            <ellipse cx="87" cy="74" rx="7" ry="4.5" fill="#FF7A68" opacity="0.34" />
          </>
        )}

        {/* eyes */}
        <g>
          {off ? (
            <>
              <rect x="40" y="62" width="11" height="2.5" rx="1.25" fill="#3A2F6B" />
              <rect x="69" y="62" width="11" height="2.5" rx="1.25" fill="#3A2F6B" />
            </>
          ) : (
            <g className="slime-blink">
              <ellipse cx="46" cy="62" rx="6" ry="8.5" fill="#3A2F6B" />
              <ellipse cx="74" cy="62" rx="6" ry="8.5" fill="#3A2F6B" />
              {/* eye sparkle */}
              <circle cx="48" cy="59" r="2.1" fill="#FFFFFF" />
              <circle cx="76" cy="59" r="2.1" fill="#FFFFFF" />
            </g>
          )}
        </g>

        {/* mouth */}
        <path
          d={off ? "M 56 80 L 64 80" : alert ? "M 55 80 Q 60 76 65 80" : "M 53 79 Q 60 86 67 79"}
          stroke="#3A2F6B" strokeWidth="2.6" strokeLinecap="round" fill="none"
        />
      </g>

      {/* a little drip running off the base (idle charm) */}
      {!off && (
        <path d="M 96 92 q 3 6 0 11 q -3 -5 0 -11 Z" fill="url(#slimeBody)" className="slime-drip" />
      )}

      {/* asleep z */}
      {off && (
        <text x="92" y="40" fontSize="16" fontWeight="800" fill="#A7A3C2" fontFamily="var(--font-display)" className="slime-z">z</text>
      )}
    </svg>
  );
}
