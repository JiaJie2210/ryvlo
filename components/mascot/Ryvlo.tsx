/**
 * Ryvlo — the original "Ryv" mascot: a clay spark-sentinel. A rounded violet
 * clay head with a sleek dark visor, a glowing eye-band, a spark crest, little
 * side fins, and floating accent bits. Layered inline SVG, CSS-driven states.
 * Design: docs/design/06-ui-clay-design.md §3.
 *
 * States: idle / thinking / acting / alert / off — all implemented via the
 * visor glow (color + motion) so every size stays legible. Exports
 * (Ryvlo / RyvloState / RyvloSize) are unchanged so every import keeps working.
 */

export type RyvloState = "idle" | "thinking" | "acting" | "alert" | "off";
export type RyvloSize = 28 | 40 | 56 | 96;

interface RyvloProps {
  state?: RyvloState;
  size?: RyvloSize;
  className?: string;
}

const CSS = `
.ryv-bob { animation: blob-bob 3.6s ease-in-out infinite; }
.ryv-bob-fast { animation: blob-bob 2.2s ease-in-out infinite; }
.ryv-shadow { animation: ryv-shadow 3.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes ryv-shadow { 0%,100% { transform: scaleX(1); opacity: .9; } 50% { transform: scaleX(.86); opacity: .6; } }
.ryv-glow { animation: ryv-glow 3s ease-in-out infinite; }
@keyframes ryv-glow { 0%,100% { opacity: .85; } 50% { opacity: .35; } }
.ryv-blink { animation: ryv-blink 5.5s infinite; transform-box: fill-box; transform-origin: center; }
@keyframes ryv-blink { 0%,93%,100% { transform: scaleY(1); } 96% { transform: scaleY(.1); } }
.ryv-scan { animation: ryv-scan 1.5s ease-in-out infinite; }
@keyframes ryv-scan { 0% { transform: translateX(-13px); opacity: 0; } 25%,75% { opacity: 1; } 100% { transform: translateX(13px); opacity: 0; } }
.ryv-spark { animation: ryv-spark 2.8s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes ryv-spark { 0%,100% { transform: scale(1) rotate(0deg); opacity: .95; } 50% { transform: scale(1.25) rotate(45deg); opacity: .7; } }
.ryv-orbit { animation: ryv-orbit 6s linear infinite; transform-box: fill-box; transform-origin: 60px 62px; }
@keyframes ryv-orbit { from { transform: rotate(0); } to { transform: rotate(360deg); } }
.ryv-z { animation: ryvloM-z 3s ease-out infinite; }
@keyframes ryvloM-z { 0% { opacity: 0; transform: translateY(4px); } 25% { opacity: .9; } 65% { opacity: 0; transform: translateY(-9px); } 100% { opacity: 0; transform: translateY(-9px); } }
`;

export function Ryvlo({ state = "idle", size = 56, className }: RyvloProps) {
  const off = state === "off";
  const thinking = state === "thinking";
  const acting = state === "acting";
  const alert = state === "alert";

  const bodyFill = off ? "url(#ryvBodyOff)" : "url(#ryvBody)";
  const sparkColor = off ? "#AFAACA" : alert ? "#FFB020" : "#B3A1FF";
  // visor eye-band glow color shifts with state
  const eyeColor = off ? "#5B5870" : alert ? "#FF6A5A" : acting ? "#9D85FF" : "#C9B6FF";
  const bobClass = off ? undefined : acting || thinking ? "ryv-bob-fast" : "ryv-bob";
  const lean = acting ? "rotate(3 60 62)" : alert ? "rotate(-2 60 62)" : undefined;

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
        <linearGradient id="ryvBody" x1="0.32" y1="0" x2="0.68" y2="1">
          <stop offset="0%" stopColor="#9D85FF" />
          <stop offset="55%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#6847E8" />
        </linearGradient>
        <linearGradient id="ryvBodyOff" x1="0.32" y1="0" x2="0.68" y2="1">
          <stop offset="0%" stopColor="#C9C5DC" />
          <stop offset="100%" stopColor="#AFAACA" />
        </linearGradient>
        <linearGradient id="ryvVisor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3A3357" />
          <stop offset="100%" stopColor="#241F3B" />
        </linearGradient>
        <filter id="ryvBlur" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>

      {/* contact shadow */}
      <ellipse
        cx="60" cy="111" rx="30" ry="6"
        fill="rgba(76,66,128,0.18)"
        style={{ filter: "blur(6px)" }}
        className={off ? undefined : "ryv-shadow"}
      />

      <g className={bobClass}>
        <g transform={lean}>
          {/* spark crest — a 4-point diamond spark on a short stem */}
          <line x1="60" y1="24" x2="60" y2="15" stroke={sparkColor} strokeWidth="3" strokeLinecap="round" />
          <path
            d="M 60 4 L 63.5 11 L 60 18 L 56.5 11 Z"
            fill={sparkColor}
            className={off ? undefined : "ryv-spark"}
          />

          {/* side fins */}
          <rect x="14" y="54" width="10" height="18" rx="5" fill={bodyFill} />
          <rect x="96" y="54" width="10" height="18" rx="5" fill={bodyFill} />

          {/* head — soft clay squircle */}
          <path
            d="M 60 22 C 38 22, 24 37, 24 60 C 24 85, 40 102, 60 102 C 80 102, 96 85, 96 60 C 96 37, 82 22, 60 22 Z"
            fill={bodyFill}
          />
          {/* clay sheen */}
          <ellipse cx="42" cy="42" rx="17" ry="10" fill="#FFFFFF" opacity="0.36" style={{ filter: "blur(7px)" }} />

          {/* visor band */}
          <rect x="31" y="50" width="58" height="23" rx="11.5" fill="url(#ryvVisor)" />
          <rect x="35" y="53" width="50" height="5" rx="2.5" fill="#FFFFFF" opacity="0.12" />

          {/* eye-band glow inside the visor */}
          <g clipPath="none">
            {off ? (
              <rect x="52" y="61" width="16" height="3" rx="1.5" fill={eyeColor} />
            ) : thinking ? (
              <g>
                <rect x="40" y="59" width="40" height="6" rx="3" fill={eyeColor} opacity="0.18" />
                <rect x="47" y="58" width="9" height="8" rx="4" fill={eyeColor} className="ryv-scan" filter="url(#ryvBlur)" />
                <rect x="47" y="58" width="9" height="8" rx="4" fill="#FFFFFF" className="ryv-scan" />
              </g>
            ) : (
              <g className="ryv-blink">
                {/* glow halo */}
                <g className={acting ? undefined : "ryv-glow"}>
                  <rect x="42" y="58" width="11" height="8" rx="4" fill={eyeColor} filter="url(#ryvBlur)" />
                  <rect x="67" y="58" width="11" height="8" rx="4" fill={eyeColor} filter="url(#ryvBlur)" />
                </g>
                {/* crisp eyes */}
                <rect x="44" y="59" width="8" height="7" rx="3.5" fill="#FFFFFF" />
                <rect x="68" y="59" width="8" height="7" rx="3.5" fill="#FFFFFF" />
              </g>
            )}
          </g>

          {/* little mouth chip below the visor */}
          <path
            d={off ? "M 56 84 L 64 84" : alert ? "M 55 86 Q 60 82 65 86" : "M 54 84 Q 60 89 66 84"}
            stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.65"
          />
        </g>

        {/* floating accent bits — orbit slowly when active */}
        {!off && (
          <g className={thinking || acting ? "ryv-orbit" : undefined} opacity="0.9">
            <circle cx="100" cy="40" r="2.6" fill={sparkColor} />
            <circle cx="20" cy="84" r="2" fill={sparkColor} opacity="0.7" />
          </g>
        )}
      </g>

      {/* asleep z */}
      {off && (
        <text x="90" y="34" fontSize="16" fontWeight="800" fill="#A7A3C2" fontFamily="var(--font-display)" className="ryv-z">z</text>
      )}
    </svg>
  );
}
