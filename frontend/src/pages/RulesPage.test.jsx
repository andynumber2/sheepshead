import { test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { render, screen, fireEvent } from '@testing-library/react'
import RulesPage from './RulesPage.jsx'
import { OPTIONS } from '../options/optionInfo.js'
import { RULES } from '../rules/rulesText.js'

// If this fails for a new option, ask for the text. The rules page is written by hand.
test('every option has its own entry with an example', () => {
  render(<RulesPage onNavigate={() => {}} />)
  for (const option of OPTIONS) {
    expect(screen.getByRole('heading', { name: option.name })).toBeInTheDocument()
    const rule = RULES.find(r => r.id === option.ruleId)
    expect(rule.optionKey).toBe(option.key)
    expect(rule.example ?? rule.parts.every(p => p.example)).toBeTruthy()
  }
  expect(screen.getByRole('heading', { name: 'Scoring' })).toBeInTheDocument()
})

test('Schwarz is said to take the place of Schneider, as the engine scores it', () => {
  render(<RulesPage onNavigate={() => {}} />)
  expect(screen.getByRole('cell', { name: /^Schwarz/ })).toHaveTextContent('counts instead of Schneider')
})

test('an address can point at one rule', () => {
  const { container } = render(<RulesPage ruleId="brent-rule" onNavigate={() => {}} />)
  expect(container.querySelector('.is-target')).toHaveTextContent('Brent rule')
})

test('goes back to the lobby', () => {
  const nav = vi.fn()
  render(<RulesPage onNavigate={nav} />)
  fireEvent.click(screen.getByRole('button', { name: 'Back to lobby' }))
  expect(nav).toHaveBeenCalledWith('/lobby')
})

test('docs/RULES.md covers every option too', () => {
  const doc = readFileSync('../docs/RULES.md', 'utf8')
  for (const text of ['Double on the bump', 'Johnny Blitz', 'Misdeal', 'Brent rule', 'Leaster', 'Doubler', 'Schwanzer']) expect(doc).toContain(text)
})
