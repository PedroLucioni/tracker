import { describe, expect, it } from 'vitest'
import { clampRatio, cleanText, errorMessage, formatNumber, formatPercent, parseOptionalNumber } from './forms'

describe('parseOptionalNumber', () => {
  it('treats blank as an empty optional value', () => {
    expect(parseOptionalNumber('  ')).toEqual({ ok: true, value: null })
  })
  it('accepts comma decimals', () => {
    expect(parseOptionalNumber('82,5')).toEqual({ ok: true, value: 82.5 })
  })
  it('enforces integer, min and max rules', () => {
    expect(parseOptionalNumber('3.5', { integer: true })).toEqual({ ok: false })
    expect(parseOptionalNumber('0', { min: 1 })).toEqual({ ok: false })
    expect(parseOptionalNumber('11', { max: 10 })).toEqual({ ok: false })
    expect(parseOptionalNumber('abc')).toEqual({ ok: false })
    expect(parseOptionalNumber('-2')).toEqual({ ok: false })
  })
})

describe('misc helpers', () => {
  it('cleans text', () => {
    expect(cleanText('  hola ')).toBe('hola')
    expect(cleanText('   ')).toBeNull()
  })
  it('extracts messages from non-Error rejections', () => {
    expect(errorMessage(new Error('boom'), 'x')).toBe('boom')
    expect(errorMessage({ message: 'rls' }, 'x')).toBe('rls')
    expect(errorMessage(null, 'x')).toBe('x')
  })
  it('formats numbers', () => {
    expect(formatNumber(82.5)).toBe('82,5')
    expect(formatPercent(0.666)).toBe('67%')
    expect(formatPercent(null)).toBe('—')
    expect(clampRatio(2)).toBe(1)
    expect(clampRatio(-1)).toBe(0)
  })
})
