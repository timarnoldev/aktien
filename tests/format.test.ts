import { expect, it } from 'vitest'
import { parseNum } from '../src/lib/format'

it('liest deutsche Zahleneingaben', () => {
  expect(['1.000', '1.234,5', '1234.5', '0,25', '0.125', '12.500.000'].map(parseNum)).toEqual([1000, 1234.5, 1234.5, 0.25, 0.125, 12500000])
  expect(parseNum('abc')).toBeNaN()
})
