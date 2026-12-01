import { expect, it } from 'vitest'
import { decodedInput, inputLimit } from './structured'

it('counts strings in unrecognized fields against the decoded input limit', () => {
  expect(() => decodedInput({ extra: 'x'.repeat(inputLimit) })).toThrowError(
    expect.objectContaining({ code: 'input-too-large' }),
  )
})

it('rejects holes in decoded arrays', () => {
  const values = [1]
  values.length = 2
  expect(() => decodedInput({ values })).toThrowError(
    expect.objectContaining({ code: 'invalid-input' }),
  )
})

it('rejects an accessor without invoking its getter', () => {
  const input = {
    get hops() {
      throw new Error('The getter was invoked')
    },
  }
  expect(() => decodedInput(input)).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})
