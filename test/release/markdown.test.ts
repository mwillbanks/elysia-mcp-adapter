import { expect, test } from 'bun:test'
import {
  parseReleaseSummary,
  renderMarkdown,
  stampRelease
} from '../../scripts/release/markdown.js'
import { releaseTitle } from '../../scripts/release/title.js'

const tick = String.fromCharCode(96)

test('keeps reference destinations and titles without leaking definitions into the overview', () => {
  const note = parseReleaseSummary(
    '[Guide] and ![Logo][guide].\n\n## Details\n\n[guide]: https://example.com/docs "Help"'
  )
  expect(note.summary).toBe(
    '[Guide](https://example.com/docs "Help") and ![Logo](https://example.com/docs "Help").'
  )
  expect(note.details).toBe('')
})
test('escaped backticks do not protect MDX prose', () => {
  const source = 'Print \\' + tick + '<Widget>' + '\\' + tick + ' and {value}.'
  expect(renderMarkdown(source)).toBe(
    'Print \\' + tick + '&lt;Widget&gt;' + '\\' + tick + ' and &#123;value&#125;.'
  )
  expect(renderMarkdown(tick + '<Widget>{value}' + tick)).toBe(tick + '<Widget>{value}' + tick)
  const multi = tick.repeat(2) + 'a ' + tick + ' <Widget>{value}' + tick.repeat(2)
  expect(renderMarkdown(multi)).toBe(multi)
  expect(renderMarkdown(tick + 'code' + tick + '### prose')).toBe(
    tick + 'code' + tick + '### prose'
  )
  expect(
    renderMarkdown(tick.repeat(3) + 'js\nexport const value = {}\n' + tick.repeat(3))
  ).toContain('export const value = {}')
})

test('summaries and optional details preserve Markdown and stamp only the whole token', () => {
  const details = [
    '# Migration',
    '',
    '| Value | Since |',
    '| --- | --- |',
    '| mode | NEXT_RELEASE |',
    '',
    tick.repeat(3) + 'mermaid',
    'flowchart TD',
    'A --> B',
    '## Details',
    tick.repeat(3)
  ].join('\n')
  expect(parseReleaseSummary('Ship a feature.\n\n## Details\n\n' + details)).toEqual({
    summary: 'Ship a feature.',
    details
  })
  expect(parseReleaseSummary('Ship a feature.')).toEqual({
    summary: 'Ship a feature.',
    details: ''
  })
  expect(stampRelease('NEXT_RELEASE and NEXT_RELEASE_TAG', '0.8.0')).toBe(
    '0.8.0 and NEXT_RELEASE_TAG'
  )
  expect(renderMarkdown(details)).toContain('## Migration')
  expect(renderMarkdown(details)).toContain('## Details\n' + tick.repeat(3))
})

test.each([
  '- Not a summary.',
  'Summary.\n\nExtra paragraph.',
  'Summary.\n\n## Details\n\nexport const value = {}',
  'Summary.\n\n## Details',
  'Summary.\n\n## Details\n\nBody.\n\n## Details\n\nOther.',
  'Summary.\n\n## Details\n\n' + tick.repeat(3) + 'ts\nconst x = 1'
])('rejects ambiguous or incomplete release input %s', (source) => {
  expect(() => parseReleaseSummary(source)).toThrow()
})

test.each([
  '    <Widget>{value}',
  '    ~~~ts\n    <Widget>{value}',
  '    ' + tick.repeat(3) + 'ts\n    <Widget>{value}'
])('preserves four-space code when details follow the release summary list %s', (details) => {
  const note = parseReleaseSummary('Summary.\n\n## Details\n\n' + details + '\n\n')
  const value = details
    .split('\n')
    .map((line) => line.slice(4))
    .join('\n')
  const fence = tick.repeat(value.includes(tick.repeat(3)) ? 4 : 3)
  expect(note.details).toBe(fence + '\n' + value + '\n' + fence)
  const expanded = '- Summary.\n\n' + note.details
  expect(renderMarkdown(expanded)).toBe(expanded)
})

const fenceContexts = [
  ['top-level', '', ''],
  ['indented', '   ', '   '],
  ['list', '- ', '  '],
  ['blockquote', '> ', '> '],
  ['quoted list', '> - ', '>   '],
  ['list quote', '- > ', '  > '],
  ['ordered list quote', '1. > ', '   > '],
  ['nested quote', '> - > ', '>   > ']
] as const

for (const marker of [tick.repeat(3), '~~~']) {
  test.each(fenceContexts)(
    'requires closed %s release fences with ' + marker,
    (_, opening, continuation) => {
      const details = opening + marker + 'ts\n' + continuation + '<Widget>{value}'
      const note = 'Summary.\n\n## Details\n\n' + details
      expect(() => parseReleaseSummary(note)).toThrow('Unclosed release code fence')
      const closed = details + '\n' + continuation + marker
      expect(parseReleaseSummary(note + '\n' + continuation + marker).details).toBe(closed)
      expect(renderMarkdown(closed)).toBe(closed)
    }
  )
}

test('release titles match core and UI navigation slugs', () => {
  expect(releaseTitle('0.8.0')).toBe('Elysia MCP Adapter 0.8.0')
  expect(releaseTitle('ui-0.2.0')).toBe('Elysia MCP Adapter UI 0.2.0')
})
