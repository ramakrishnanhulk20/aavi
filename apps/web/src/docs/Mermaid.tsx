import { CodeBlock, Pre } from 'fumadocs-ui/components/codeblock'
import { render } from 'pele'
import { useId } from 'react'

// Diagrams are drawn on the server while the pages are built, so no diagram code reaches the browser.
// A second, narrower drawing is shown on small screens when it is actually narrower.
export function Mermaid({ chart }: { chart: string }) {
  const id = useId()

  try {
    const wide = render(chart, { idPrefix: id })
    const narrow = render(chart, { idPrefix: `${id}narrow`, maxWidth: 320 })

    if (narrow.width >= wide.width) {
      return (
        <figure className="docs-diagram">
          <div dangerouslySetInnerHTML={{ __html: wide.svg }} />
        </figure>
      )
    }

    return (
      <figure className="docs-diagram">
        <div className="@container">
          <div className="@max-[600px]:hidden" dangerouslySetInnerHTML={{ __html: wide.svg }} />
          <div className="@min-[600px]:hidden" dangerouslySetInnerHTML={{ __html: narrow.svg }} />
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
