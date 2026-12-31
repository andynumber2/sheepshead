import { describe, test, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSelection } from './useSelection.js'

const setup = props => renderHook(p => useSelection(p), { initialProps: { resetKey: 'a', limit: 1, ...props } })

describe('useSelection', () => {
  test('one card: a tap lifts it, another card takes its place', () => {
    const { result } = setup()
    act(() => result.current.toggle('AC'))
    expect(result.current.lifted).toEqual(['AC'])
    act(() => result.current.toggle('AS'))
    expect(result.current.lifted).toEqual(['AS'])
    act(() => result.current.toggle('AS'))
    expect(result.current.lifted).toEqual([])
  })

  test('two cards: a third tap does nothing until one is put back', () => {
    const { result } = setup({ limit: 2 })
    for (const id of ['AC', 'AS', 'AH']) act(() => result.current.toggle(id))
    expect(result.current.lifted).toEqual(['AC', 'AS'])
    act(() => result.current.toggle('AC'))
    act(() => result.current.toggle('AH'))
    expect(result.current.lifted).toEqual(['AS', 'AH'])
  })

  test('a poll that changes nothing keeps the lifted cards; a new turn or phase puts them back', () => {
    const { result, rerender } = setup()
    act(() => result.current.toggle('AC'))
    rerender({ resetKey: 'a', limit: 1 })
    expect(result.current.lifted).toEqual(['AC'])
    rerender({ resetKey: 'b', limit: 1 })
    expect(result.current.lifted).toEqual([])
    rerender({ resetKey: 'a', limit: 1 })
    expect(result.current.lifted).toEqual([])
  })
})
