import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AssistantMarkdown, parseBlocks } from './AssistantMarkdown'

afterEach(cleanup)

describe('parseBlocks', () => {
  it('splits paragraphs, lists and headings', () => {
    expect(parseBlocks('Hola\ncómo estás\n\n- uno\n- dos\n1. a\n2. b\n\n## Título')).toEqual([
      { type: 'paragraph', lines: ['Hola', 'cómo estás'] },
      { type: 'list', ordered: false, items: ['uno', 'dos'] },
      { type: 'list', ordered: true, items: ['a', 'b'] },
      { type: 'heading', text: 'Título' },
    ])
  })
})

describe('AssistantMarkdown', () => {
  it('renders bold, italic, code, lists and line breaks as elements', () => {
    const { container } = render(<AssistantMarkdown text={'Comiste **780 kcal** y *bien*\nsegunda línea\n\n- `pan`\n- queso'} />)
    expect(container.querySelector('strong')).toHaveTextContent('780 kcal')
    expect(container.querySelector('em')).toHaveTextContent('bien')
    expect(container.querySelector('br')).toBeInTheDocument()
    expect(container.querySelector('code')).toHaveTextContent('pan')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('never injects HTML: tags are shown as text', () => {
    const { container } = render(<AssistantMarkdown text={'<img src=x onerror=alert(1)> <script>alert(1)</script>'} />)
    expect(container.querySelector('img, script')).toBeNull()
    expect(container).toHaveTextContent('<script>alert(1)</script>')
  })

  it('only links http(s) URLs, opening them safely', () => {
    const { container } = render(<AssistantMarkdown text={'[ok](https://example.com/a) y [mal](javascript:alert(1))'} />)
    const links = container.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', 'https://example.com/a')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
    expect(container).toHaveTextContent('[mal](javascript:alert(1))')
  })

  it('leaves unfinished markers as plain text while streaming', () => {
    const { container } = render(<AssistantMarkdown text="Voy **registrando" />)
    expect(container.querySelector('strong')).toBeNull()
    expect(container).toHaveTextContent('Voy **registrando')
  })
})
