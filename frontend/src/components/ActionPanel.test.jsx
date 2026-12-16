import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import ActionPanel from './ActionPanel.jsx'

const pickingState = (potentialBlitzes) => ({
  phase: 'picking',
  pickOrder: ['1', '2', '3', '4', '5'],
  pickIndex: 0,
  doublerMultiplier: 1,
  potentialBlitzes,
})

const renderPanel = (potentialBlitzes, props = {}) => {
  const onAction = vi.fn().mockResolvedValue()
  render(<ActionPanel state={pickingState(potentialBlitzes)} myUserId="1" myHand={[]} onAction={onAction} {...props} />)
  return onAction
}

describe('ActionPanel: blitz buttons', () => {
  test('shows a button per available blitz', () => {
    renderPanel([{ userId: '1', type: 'black' }, { userId: '1', type: 'johnny' }])
    expect(screen.getByText('Black Blitz?')).toBeTruthy()
    expect(screen.getByText('Johnny Blitz?')).toBeTruthy()
    expect(screen.queryByText('Red Blitz?')).toBeNull()
  })

  test('shows buttons in black, red, johnny order', () => {
    renderPanel([{ userId: '1', type: 'johnny' }, { userId: '1', type: 'red' }])
    const labels = screen.getAllByText(/Blitz\?$/).map(b => b.textContent)
    expect(labels).toEqual(['Red Blitz?', 'Johnny Blitz?'])
  })

  test('sends the chosen type', async () => {
    const onAction = renderPanel([{ userId: '1', type: 'black' }, { userId: '1', type: 'johnny' }])
    await act(async () => { fireEvent.click(screen.getByText('Johnny Blitz?')) })
    expect(onAction).toHaveBeenCalledWith('blitz', { type: 'johnny' })
  })

  test('highlights only the suggested blitz', () => {
    renderPanel([{ userId: '1', type: 'black' }, { userId: '1', type: 'johnny' }], { suggestedAction: 'blitz:black' })
    expect(screen.getByText('Black Blitz?').className).toContain('btn-suggested')
    expect(screen.getByText('Johnny Blitz?').className).not.toContain('btn-suggested')
  })
})
