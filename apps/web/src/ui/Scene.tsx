import type { Ref } from 'react'
import { MOTIF_PATH } from './Motif'
import { makeStars } from './stars'

export const SEG_UTILITY_D = 'M 338 800 C 430 800 450 770 540 770 L 820 770'
export const SEG_HOME_D = 'M 820 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600'
export const PULSE_D = 'M 338 800 C 430 800 450 770 540 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600'

export interface SceneProps {
  viewBox: string
  preserveAspectRatio: string
  reducedMotion: boolean
  boxRef?: Ref<HTMLDivElement>
  svgRef?: Ref<SVGSVGElement>
  canvasRef?: Ref<HTMLCanvasElement>
}

const STARS = makeStars()
const SKYLINE_HEIGHTS = [70, 110, 85, 140, 95, 60, 120, 100, 75, 130, 90, 65, 115, 80]

export function Scene({ viewBox, preserveAspectRatio, reducedMotion, boxRef, svgRef, canvasRef }: SceneProps) {
  return (
    <div className="scene-box" ref={boxRef}>
      <svg
        ref={svgRef}
        className="scene"
        viewBox={viewBox}
        preserveAspectRatio={preserveAspectRatio}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id="sky-gradient" gradientUnits="userSpaceOnUse" x1={0} y1={-600} x2={0} y2={640}>
            <stop offset={0} style={{ stopColor: 'var(--color-night-0)' }} />
            <stop offset={1} stopColor="#0C1424" />
          </linearGradient>
          <radialGradient id="backlight-gradient">
            <stop offset={0} stopOpacity={0.12} style={{ stopColor: 'var(--color-aavi)' }} />
            <stop offset={1} stopOpacity={0} style={{ stopColor: 'var(--color-aavi)' }} />
          </radialGradient>
          <pattern id="soil-hatch" width={14} height={14} patternUnits="userSpaceOnUse">
            <path d="M0 14 L14 0" stroke="#FFFFFF" strokeOpacity={0.035} strokeWidth={1} />
          </pattern>
          <filter id="pulse-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation={4} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="glow-blur" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation={7} />
          </filter>
        </defs>

        <g id="sky" className="scene-fade">
          <rect x={-200} y={-600} width={2000} height={2000} fill="url(#sky-gradient)" />
        </g>

        <g id="stars">
          {STARS.map((s) => (
            <circle key={`${s.x},${s.y}`} cx={s.x} cy={s.y} r={s.r} opacity={s.opacity} style={{ fill: 'var(--color-ink)' }}>
              {s.twinkleSeconds !== null && !reducedMotion ? (
                <animate
                  attributeName="opacity"
                  values={`${s.opacity};0.1;${s.opacity}`}
                  keyTimes="0;0.5;1"
                  calcMode="spline"
                  keySplines="0.42 0 0.58 1;0.42 0 0.58 1"
                  dur={`${s.twinkleSeconds}s`}
                  repeatCount="indefinite"
                />
              ) : null}
            </circle>
          ))}
        </g>

        <g id="backlight">
          <circle id="backlight-circle" cx={1130} cy={380} r={520} fill="url(#backlight-gradient)" />
        </g>

        <g id="skyline" className="scene-fade">
          {SKYLINE_HEIGHTS.map((h, i) => (
            <rect key={i} x={-200 + 140 * i} y={640 - h} width={140} height={h} fill="#0B1220" />
          ))}
          <rect x={262} y={420} width={68} height={52} rx={6} fill="#0E1628" />
          <polygon points="256,420 296,394 336,420" fill="#0E1628" />
          <line x1={268} y1={472} x2={258} y2={640} stroke="#0E1628" strokeWidth={4} />
          <line x1={324} y1={472} x2={334} y2={640} stroke="#0E1628" strokeWidth={4} />
          <path d="M266.3 500 L331.6 600 M325.7 500 L260.4 600" fill="none" stroke="#0E1628" strokeWidth={3} />
        </g>

        <g id="ground">
          <rect x={-200} y={640} width={960} height={24} style={{ fill: 'var(--color-night-1)' }} />
          <rect x={760} y={634} width={140} height={30} fill="#151E2B" />
          <rect x={900} y={640} width={900} height={24} fill="#0B1411" />
        </g>

        <g id="house">
          <rect x={1210} y={345} width={26} height={55} fill="#0D1420" stroke="#1C2738" strokeWidth={1.5} />
          <rect x={960} y={430} width={320} height={210} fill="#0D1420" stroke="#1C2738" strokeWidth={1.5} />
          <polygon points="940,430 1120,318 1300,430" fill="#0A1019" stroke="#1C2738" strokeWidth={1.5} />
          <rect x={1000} y={520} width={56} height={64} fill="#0A1019" stroke="#1C2738" strokeWidth={1.5} />
          <rect x={1184} y={520} width={56} height={64} fill="#0A1019" stroke="#1C2738" strokeWidth={1.5} />
          <rect x={1094} y={452} width={52} height={46} fill="#0A1019" stroke="#1C2738" strokeWidth={1.5} />
          <rect
            id="win-up"
            className="win-up"
            x={1094}
            y={452}
            width={52}
            height={46}
            fillOpacity={0}
            style={{ fill: 'var(--color-aavi)' }}
          />
          <rect x={1108} y={560} width={40} height={80} fill="#111A28" />
          <rect x={1096} y={636} width={64} height={4} fill="#1C2738" />
        </g>

        <g id="soil">
          <rect x={-200} y={664} width={2000} height={736} fill="#070A10" />
          <rect x={-200} y={664} width={2000} height={736} fill="url(#soil-hatch)" />
        </g>

        <g id="basement">
          <rect x={960} y={664} width={320} height={140} fill="#080C13" stroke="#1C2738" strokeWidth={1.5} strokeDasharray="4 4" />
          <rect id="meter" x={1000} y={730} width={28} height={20} fill="none" strokeWidth={1.5} style={{ stroke: 'var(--color-ink-3)' }} />
        </g>

        <g id="property-line">
          <line x1={820} y1={600} x2={820} y2={980} stroke="#FFFFFF" strokeOpacity={0.15} strokeWidth={1} strokeDasharray="6 6" />
        </g>

        <g id="curb-box">
          <line x1={820} y1={770} x2={820} y2={640} strokeWidth={1} strokeOpacity={0.6} strokeDasharray="3 4" style={{ stroke: 'var(--color-ink-3)' }} />
        </g>

        <g id="main">
          <circle cx={300} cy={800} r={38} stroke="#2A3547" strokeWidth={3} style={{ fill: 'var(--color-night-1)' }} />
          <circle cx={300} cy={800} r={30} fillOpacity={0.15} style={{ fill: 'var(--color-aavi)' }} />
        </g>

        <g id="pipe">
          <path id="seg-utility" d={SEG_UTILITY_D} pathLength={1000} fill="none" stroke="#1A2433" strokeWidth={10} strokeLinecap="round" />
          <path id="seg-home" d={SEG_HOME_D} pathLength={1000} fill="none" stroke="#1A2433" strokeWidth={10} strokeLinecap="round" />
          <path
            d="M1030 600 L1030 590 L1046 590 L1046 596"
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            style={{ stroke: 'var(--color-ink-3)' }}
          />
        </g>

        <g id="pulse" filter="url(#pulse-glow)">
          <path
            id="pulse-path"
            d={PULSE_D}
            pathLength={1000}
            fill="none"
            strokeWidth={6}
            strokeLinecap="round"
            strokeDasharray="28 1000"
            strokeDashoffset={1028}
            opacity={0.7}
            style={{ stroke: 'var(--color-aavi)' }}
          />
        </g>

        {/* The camera gives these six a colour by id. Until then they draw nothing. The fx paths have no pathLength so their dashes are measured in world units. */}
        <path id="overlay-utility" d={SEG_UTILITY_D} pathLength={1000} fill="none" stroke="none" strokeWidth={8} strokeLinecap="round" />
        <path id="overlay-home" d={SEG_HOME_D} pathLength={1000} fill="none" stroke="none" strokeWidth={8} strokeLinecap="round" />
        <path
          id="glow-utility"
          d={SEG_UTILITY_D}
          pathLength={1000}
          fill="none"
          stroke="none"
          strokeWidth={16}
          strokeLinecap="round"
          filter="url(#glow-blur)"
        />
        <path
          id="glow-home"
          d={SEG_HOME_D}
          pathLength={1000}
          fill="none"
          stroke="none"
          strokeWidth={16}
          strokeLinecap="round"
          filter="url(#glow-blur)"
        />
        <path id="fx-utility" d={SEG_UTILITY_D} fill="none" stroke="none" strokeWidth={8} strokeLinecap="butt" />
        <path id="fx-home" d={SEG_HOME_D} fill="none" stroke="none" strokeWidth={8} strokeLinecap="butt" />

        <g id="curb-stop" transform="translate(806 762) scale(1.1667 1.1429)">
          <path d={MOTIF_PATH} style={{ fill: 'var(--color-ink)' }} />
        </g>

        <g id="labels" className="scene-labels">
          <text x={300} y={862} textAnchor="middle">WATER MAIN</text>
          <text x={600} y={745} textAnchor="middle">UTILITY SIDE</text>
          <text x={900} y={728} textAnchor="middle">HOME SIDE</text>
          <text x={820} y={812} textAnchor="middle">CURB STOP</text>
          <text x={820} y={830} textAnchor="middle">WHERE OWNERSHIP CHANGES</text>
        </g>
      </svg>
      <canvas ref={canvasRef} className="ghost-canvas" aria-hidden="true" />
    </div>
  )
}
