import { describe, expect, it } from 'bun:test'
import { defaultTheme, resolveTheme, themeCssVariables } from '../src/index.js'

describe('resolveTheme', () => {
  it('falls back to the default for undefined-valued tokens', () => {
    expect(resolveTheme({ primary: undefined }).primary).toBe(defaultTheme.primary)
    expect(resolveTheme({ primary: '#2563eb' }).primary).toBe('#2563eb')
    expect(resolveTheme().primary).toBe(defaultTheme.primary)
  })
})

describe('theme.css defaults', () => {
  it('match defaultTheme tokens exactly (TS/CSS parity)', async () => {
    const css = await Bun.file(new URL('../src/theme/theme.css', import.meta.url)).text()
    const rootBlock = css.match(/:root \{([\s\S]*?)\n\}/)?.[1] ?? ''
    const cssVariables = Object.fromEntries(
      [...rootBlock.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [
        name?.trim(),
        value?.trim()
      ])
    )

    const expected = Object.fromEntries(
      Object.entries(themeCssVariables(defaultTheme)).map(([variable, value]) => [
        variable.replace(/^--/, ''),
        value
      ])
    )

    expect(cssVariables).toEqual(expected)
  })
})
