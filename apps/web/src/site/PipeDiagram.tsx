import { MOTIF_PATH } from '../ui/Motif'
import { IDLE_DIAGRAM_LABEL, diagramLabel, hasGalvanized, hasLead, segmentTokens, segmentWords } from './diagramModel'
import type { WindowScreen } from './windowTypes'

const UTILITY_PATH = 'M140 170 H446'
const HOME_PATH = 'M494 170 H850 V92'
const WHOLE_PATH = 'M140 170 H850 V92'

// The straight runs of each side, where the galvanized flecks sit. The upright part of the home side is left out.
const UTILITY_RUN: readonly [number, number] = [140, 446]
const HOME_RUN: readonly [number, number] = [494, 850]
const FLECK_COUNT = 7
const FLECK_STAGGER_MS = 120

// When each side finishes drawing, so what follows it starts after the line has arrived.
const UTILITY_DONE_MS = 850
const HOME_DONE_MS = 1600

export interface PipeDiagramProps {
  screen: WindowScreen
  reducedMotion: boolean
}

function fleckX(run: readonly [number, number], index: number): number {
  return run[0] + ((run[1] - run[0]) * (index + 0.5)) / FLECK_COUNT
}

function Flecks({ run, startMs }: { run: readonly [number, number]; startMs: number }) {
  return (
    <>
      {Array.from({ length: FLECK_COUNT }, (_, index) => (
        <circle
          key={index}
          className="ap-dust"
          cx={fleckX(run, index)}
          cy={170}
          r={2.5}
          style={{ animationDelay: `${startMs + index * FLECK_STAGGER_MS}ms` }}
        />
      ))}
    </>
  )
}

export function PipeDiagram({ screen, reducedMotion }: PipeDiagramProps) {
  const answer = screen.kind === 'answer' ? screen : null
  const label = answer === null ? IDLE_DIAGRAM_LABEL : diagramLabel(answer.view)
  const tokens = answer === null ? null : segmentTokens(answer.view)
  const words = answer === null ? null : segmentWords(answer.view)
  const lead = answer === null ? null : hasLead(answer.view)
  const galvanized = answer === null ? null : hasGalvanized(answer.view)
  const showPulse = !reducedMotion && (screen.kind === 'idle' || screen.kind === 'busy')
  const pulseDuration = screen.kind === 'busy' ? '1.4s' : '3.2s'
  const showLeadHalo = !reducedMotion && lead !== null && (lead.utility || lead.home)
  const showFlecks = !reducedMotion && galvanized !== null && (galvanized.utility || galvanized.home)

  return (
    <div className={screen.kind === 'notice' ? 'ap-diagram-wrap is-dim' : 'ap-diagram-wrap'}>
      <svg className="ap-diagram" viewBox="0 0 960 250" role="img" aria-label={label}>
        <rect className="ap-soil" x={0} y={92} width={960} height={158} />
        <line className="ap-ground" x1={0} y1={92} x2={960} y2={92} />
        <text className="ap-svg-label" x={40} y={76}>
          Street
        </text>

        <circle className="ap-main-ring" cx={110} cy={170} r={30} />
        <circle className="ap-main-core" cx={110} cy={170} r={20} />
        <text className="ap-svg-label" x={110} y={228} textAnchor="middle">
          Water main
        </text>

        <line className="ap-line-above" x1={470} y1={40} x2={470} y2={92} />
        <line className="ap-line-below" x1={470} y1={92} x2={470} y2={156} />

        <path className="ap-pipe-outer" d={UTILITY_PATH} />
        <path className="ap-pipe-inner" d={UTILITY_PATH} />
        <path className="ap-pipe-outer" d={HOME_PATH} />
        <path className="ap-pipe-inner" d={HOME_PATH} />

        {answer !== null && tokens !== null && (
          <g key={`overlay-${answer.requestId}`}>
            <path
              className="ap-overlay ap-overlay--utility"
              d={UTILITY_PATH}
              pathLength={1}
              style={{ stroke: tokens.utility }}
            />
            <path className="ap-overlay ap-overlay--home" d={HOME_PATH} pathLength={1} style={{ stroke: tokens.home }} />
          </g>
        )}

        <g transform="translate(446 156) scale(2)">
          <path
            key={answer === null ? 'resting' : answer.requestId}
            className={answer === null ? 'ap-valve' : 'ap-valve ap-valve--pop'}
            d={MOTIF_PATH}
          />
        </g>
        <text className="ap-svg-label" x={470} y={228} textAnchor="middle">
          Curb stop
        </text>

        <rect className="ap-house-line ap-house-wall" x={790} y={40} width={120} height={52} />
        <path className="ap-house-line ap-house-roof" d="M776 44 L850 6 L924 44" />
        <rect className="ap-house-line ap-house-part" x={838} y={62} width={24} height={30} rx={2} />
        <rect className="ap-house-line ap-house-part" x={806} y={54} width={20} height={16} rx={2} />
        <rect className="ap-house-line ap-house-part" x={874} y={54} width={20} height={16} rx={2} />

        <text className="ap-svg-label" x={293} y={228} textAnchor="middle">
          Utility side
        </text>
        <text className="ap-svg-label" x={672} y={228} textAnchor="middle">
          Home side
        </text>

        {answer !== null && tokens !== null && words !== null && (
          <g key={`words-${answer.requestId}`}>
            <text
              className="ap-svg-word ap-svg-word--utility"
              x={293}
              y={146}
              textAnchor="middle"
              style={{ fill: tokens.utility }}
            >
              {words.utility}
            </text>
            <text
              className="ap-svg-word ap-svg-word--home"
              x={672}
              y={146}
              textAnchor="middle"
              style={{ fill: tokens.home }}
            >
              {words.home}
            </text>
          </g>
        )}

        {showPulse && (
          <g key={screen.kind} className="ap-pipe-pulse">
            <circle className="ap-pulse-halo" r={11}>
              <animateMotion path={WHOLE_PATH} dur={pulseDuration} repeatCount="indefinite" />
            </circle>
            <circle className="ap-pulse-core" r={5}>
              <animateMotion path={WHOLE_PATH} dur={pulseDuration} repeatCount="indefinite" />
            </circle>
          </g>
        )}

        {answer !== null && lead !== null && showLeadHalo && (
          <g key={`halo-${answer.requestId}`}>
            {lead.utility && <path className="ap-halo ap-halo--utility" d={UTILITY_PATH} />}
            {lead.home && <path className="ap-halo ap-halo--home" d={HOME_PATH} />}
          </g>
        )}

        {answer !== null && galvanized !== null && showFlecks && (
          <g key={`flecks-${answer.requestId}`}>
            {galvanized.utility && <Flecks run={UTILITY_RUN} startMs={UTILITY_DONE_MS} />}
            {galvanized.home && <Flecks run={HOME_RUN} startMs={HOME_DONE_MS} />}
          </g>
        )}
      </svg>

      <div className="ap-diagram-rows" aria-hidden="true">
        <span>Water main</span>
        <span>Curb stop</span>
        <span>Home side</span>
      </div>
      {tokens !== null && words !== null && (
        <div className="ap-diagram-words" aria-hidden="true">
          <span style={{ color: tokens.utility }}>{words.utility}</span>
          <span style={{ color: tokens.home }}>{words.home}</span>
        </div>
      )}
    </div>
  )
}
