import { CodeBlock, Pre } from 'fumadocs-ui/components/codeblock'
import { render } from 'pele'
import { useId, type CSSProperties } from 'react'

// Labels are drawn at 14px. A drawing may shrink to 72 percent of its own width, labels near 10px, and no further:
// past that the figure scrolls sideways (docs.css). Shrunk to fit the column, the widest one had 2.9px labels.
const SMALLEST_SCALE = 0.72
const HINT_PAST_PX = 600

function sizes(width: number): CSSProperties {
  return { '--diagram-w': `${width}px`, '--diagram-min': `${Math.round(width * SMALLEST_SCALE)}px` } as CSSProperties
}

function Hint({ always }: { always: boolean }) {
  return (
    <figcaption className={always ? 'docs-diagram-hint docs-diagram-hint--always' : 'docs-diagram-hint'}>
      Scroll sideways to follow the diagram.
    </figcaption>
  )
}

// Diagrams are drawn on the server while the pages are built, so no diagram code reaches the browser.
// A second, narrower drawing is shown on small screens when it is actually narrower.
export function Mermaid({ chart }: { chart: string }) {
  const id = useId()

  try {
    const wide = render(chart, { idPrefix: id })
    const narrow = render(chart, { idPrefix: `${id}narrow`, maxWidth: 320 })
    const wideScrolls = wide.width * SMALLEST_SCALE > HINT_PAST_PX

    if (narrow.width >= wide.width) {
      return (
        <figure className="docs-diagram">
          <Hint always={wideScrolls} />
          <div style={sizes(wide.width)} dangerouslySetInnerHTML={{ __html: wide.svg }} />
        </figure>
      )
    }

    return (
      <figure className="docs-diagram">
        <Hint always={wideScrolls} />
        <div className="@container">
          <div className="@max-[600px]:hidden" style={sizes(wide.width)} dangerouslySetInnerHTML={{ __html: wide.svg }} />
          <div className="@min-[600px]:hidden" style={sizes(narrow.width)} dangerouslySetInnerHTML={{ __html: narrow.svg }} />
        </div>
      </figure>
    )
  } catch {
    return (
      <CodeBlock title="Mermaid">
        <Pre>{chart}</Pre>
      </CodeBlock>
    )
  }
}
