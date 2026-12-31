import type { ReactNode } from 'react'
import type { Inline } from '../lib/markdown'
import { parseMarkdown } from '../lib/markdown'
import './Markdown.css'

const NUMBER_LIKE = /^[-+\u2212$\d.,%\s]+$/

/** A column is set as figures only when every cell in it is a number, an amount or a percentage. */
export function isNumericColumn(rows: Inline[][][], column: number): boolean {
  const cells = rows.map((row) => (row[column] ?? []).map((part) => part.text).join(''))
  return cells.length > 0 && cells.every((cell) => /\d/.test(cell) && NUMBER_LIKE.test(cell))
}

function renderInline(parts: Inline[]): ReactNode[] {
  return parts.map((part, index) => {
    if (part.kind === 'bold') return <strong key={index}>{part.text}</strong>
    if (part.kind === 'em') return <em key={index}>{part.text}</em>
    if (part.kind === 'code') return <code key={index}>{part.text}</code>
    return part.text
  })
}

/**
 * Renders assistant Markdown. Every piece of text goes through React as a string, so
 * HTML in a message is shown as written and never run.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="markdown">
      {parseMarkdown(source).map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return <h3 key={index}>{renderInline(block.content)}</h3>
          case 'paragraph':
            return <p key={index}>{renderInline(block.content)}</p>
          case 'code':
            return <pre key={index}>{block.text}</pre>
          case 'list': {
            const items = block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)
            return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>
          }
          case 'table': {
            const numericColumns = block.header.map((_, column) => isNumericColumn(block.rows, column))
            return (
              <table key={index}>
                <thead>
                  <tr>
                    {block.header.map((cell, cellIndex) => (
                      <th key={cellIndex} scope="col" className={numericColumns[cellIndex] ? 'num' : undefined}>
                        {renderInline(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          className={numericColumns[cellIndex] ? 'num' : undefined}
                          data-label={(block.header[cellIndex] ?? []).map((part) => part.text).join('')}
                        >
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        }
      })}
    </div>
  )
}
