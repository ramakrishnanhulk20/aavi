// The valve mark: the bowtie that plumbing drawings use for a valve.
export const MOTIF_PATH = 'M1 1 L12 7 L1 13 Z M23 1 L12 7 L23 13 Z'

export function Motif({ width = 24, height = 14, className }: { width?: number; height?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 14" width={width} height={height} aria-hidden="true" focusable="false" className={className}>
      <path d={MOTIF_PATH} fill="currentColor" />
    </svg>
  )
}
