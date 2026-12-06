import { Fragment, type ReactNode } from 'react'

// Markdown mínimo para las respuestas del asistente: párrafos, saltos de línea,
// listas (con viñeta y numeradas), títulos, **negrita**, *cursiva*, `código` y
// links https. Todo se arma con elementos de React (nunca HTML crudo), así que
// el texto del modelo no puede inyectar marcado.

export type MdBlock =
  | { type: 'paragraph'; lines: string[] }
  | { type: 'heading'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }

const BULLET = /^\s*(?:[-*•])\s+(.*)$/
const ORDERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/

export function parseBlocks(source: string): MdBlock[] {
  const blocks: MdBlock[] = []
  let current: MdBlock | null = null
  const close = () => { current = null }

  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) { close(); continue }
    const heading = line.match(HEADING)
    if (heading) { blocks.push({ type: 'heading', text: heading[1].trim() }); close(); continue }
    const bullet = line.match(BULLET)
    const ordered = bullet ? null : line.match(ORDERED)
    const item = bullet ?? ordered
    if (item) {
      const isOrdered = Boolean(ordered)
      if (current?.type === 'list' && current.ordered === isOrdered) current.items.push(item[1])
      else { current = { type: 'list', ordered: isOrdered, items: [item[1]] }; blocks.push(current) }
      continue
    }
    if (current?.type === 'paragraph') current.lines.push(line.trim())
    else { current = { type: 'paragraph', lines: [line.trim()] }; blocks.push(current) }
  }
  return blocks
}

const INLINE = /(\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|`([^`\n]+?)`|\[([^\]\n]+?)\]\((https?:\/\/[^\s)]+)\)|\*([^*\s][^*\n]*?)\*)/

/** Convierte una línea con marcado inline en nodos de React. */
export function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  let index = 0
  while (rest) {
    const match = INLINE.exec(rest)
    if (!match) { nodes.push(rest); break }
    if (match.index > 0) nodes.push(rest.slice(0, match.index))
    const key = `${keyPrefix}-${index++}`
    if (match[2] !== undefined || match[3] !== undefined) nodes.push(<strong key={key}>{renderInline(match[2] ?? match[3], key)}</strong>)
    else if (match[4] !== undefined) nodes.push(<code key={key}>{match[4]}</code>)
    else if (match[5] !== undefined) nodes.push(<a key={key} href={match[6]} target="_blank" rel="noopener noreferrer">{match[5]}</a>)
    else nodes.push(<em key={key}>{renderInline(match[7], key)}</em>)
    rest = rest.slice(match.index + match[0].length)
  }
  return nodes
}

export function AssistantMarkdown({ text }: { text: string }) {
  const blocks = parseBlocks(text)
  return (
    <div className="md">
      {blocks.map((block, index) => {
        const key = `b${index}`
        if (block.type === 'heading') return <p key={key} className="md__heading"><strong>{renderInline(block.text, key)}</strong></p>
        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul'
          return <Tag key={key}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item, `${key}-${itemIndex}`)}</li>)}</Tag>
        }
        return (
          <p key={key}>
            {block.lines.map((line, lineIndex) => <Fragment key={lineIndex}>{lineIndex > 0 ? <br /> : null}{renderInline(line, `${key}-${lineIndex}`)}</Fragment>)}
          </p>
        )
      })}
    </div>
  )
}
