import { describe, test, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PlayerSeat from './PlayerSeat.jsx'

const human = { username: 'sam', bot_type: null, stand_in: null }

describe('PlayerSeat BOT badge', () => {
  test('a human seat with stand_in replaced shows the BOT badge', () => {
    render(<PlayerSeat player={{ ...human, stand_in: 'replaced' }} />)
    expect(screen.getByText('BOT')).toBeTruthy()
  })

  test('a human seat with stand_in left shows the BOT badge', () => {
    render(<PlayerSeat player={{ ...human, stand_in: 'left' }} />)
    expect(screen.getByText('BOT')).toBeTruthy()
  })

  test('a normal human seat shows no BOT badge', () => {
    render(<PlayerSeat player={human} />)
    expect(screen.queryByText('BOT')).toBeNull()
  })
})

describe('PlayerSeat blitz badge', () => {
  test('a picker with a johnny blitz shows the Johnny Blitz badge', () => {
    render(<PlayerSeat player={human} isPicker blitzType="johnny" />)
    expect(screen.getByText('Johnny Blitz')).toBeTruthy()
  })
})
