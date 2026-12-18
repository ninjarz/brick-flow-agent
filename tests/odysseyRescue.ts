import type { WorldScenarioGraphNode } from '../src/types/world'

// The two editions give different directions to Elpenor. Compare the full
// graph except these localized strings; keep IDs, triggers, timings and rewards.
export const withoutRescueCopy = (node: WorldScenarioGraphNode): WorldScenarioGraphNode => {
  if (node.kind === 'wait' && (node.id === 'od-m5-sail-wait' || node.id === 'od-c2')) {
    return { ...node, description: undefined, cases: node.cases.map(c => c.id === 'wake' ? { ...c, label: undefined } : c) }
  }
  if (node.kind === 'action' && node.id === 'od-m5-act-13' && node.action.type === 'add-story') {
    return { ...node, action: { ...node.action, title: '', body: '' } }
  }
  if (node.kind === 'dialogue' && node.id === 'od-m6-elp-say') {
    return { ...node, lines: node.lines.map(line => ({ ...line, text: '', durationSeconds: 0 })) }
  }
  if (node.kind === 'action' && node.id === 'od-m6-elp-act-3' && node.action.type === 'adjust-relationship') {
    return { ...node, action: { ...node.action, reason: '' } }
  }
  if (node.kind === 'dialogue' && node.id === 'od-c2-say') {
    return { ...node, lines: node.lines.map(line => ({ ...line, text: '' })) }
  }
  if (node.kind === 'action' && node.id === 'od-c2-act-1' && node.action.type === 'grant-clue') {
    return { ...node, action: { ...node.action, clue: { ...node.action.clue, text: '' } } }
  }
  return node
}
