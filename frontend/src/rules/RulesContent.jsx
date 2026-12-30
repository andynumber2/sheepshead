import { useEffect, useRef } from 'react'
import './rules.css'
import CardTile from '../ui/CardTile.jsx'
import { words } from '../lib/wording.js'
import { SUMMARY, TRUMP_ORDER, CARD_VALUES, RULES, SCORING, MULTIPLIERS } from './rulesText.js'

// The whole rules text. `ruleId` scrolls to one house rule and marks it.
export default function RulesContent({ ruleId = null }) {
  const target = useRef(null)
  useEffect(() => { target.current?.scrollIntoView?.({ block: 'start' }) }, [ruleId])

  return (
    <div className="rules">
      <section>
        <h3>{words.rulesPage.summary}</h3>
        {SUMMARY.map(text => <p key={text}>{text}</p>)}
        <p>{words.rulesPage.trumpOrder}</p>
        <div className="tiles">{TRUMP_ORDER.map(id => <CardTile key={id} id={id} />)}</div>
        <Rows head={[words.rulesPage.card, words.rulesPage.points]} rows={CARD_VALUES} />
      </section>
      {RULES.map(rule => (
        <section key={rule.id} id={`rule-${rule.id}`} ref={rule.id === ruleId ? target : undefined} className={rule.id === ruleId ? 'is-target' : undefined}>
          <h3>{words.options[rule.optionKey]}</h3>
          {rule.paragraphs.map(text => <p key={text}>{text}</p>)}
          {rule.parts?.map(part => (
            <div key={part.name} className="stack">
              <p><b>{part.name}.</b> {part.text}</p>
              <p className="example">{part.example}</p>
            </div>
          ))}
          {rule.example && <p className="example">{rule.example}</p>}
        </section>
      ))}
      <section>
        <h3>{words.rulesPage.scoring}</h3>
        <Rows head={[words.rulesPage.result, words.rulesPage.scores]} rows={SCORING} />
        <p>{words.rulesPage.multiply}</p>
        <Rows head={[words.rulesPage.raises, words.rulesPage.stakes]} rows={MULTIPLIERS} />
      </section>
    </div>
  )
}

function Rows({ head, rows }) {
  return (
    <table>
      <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row[0]}>{row.map(cell => <td key={cell}>{cell}</td>)}</tr>)}</tbody>
    </table>
  )
}
