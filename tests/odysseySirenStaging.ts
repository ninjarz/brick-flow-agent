import type { WorldScenarioGraphNode } from '../src/types/world'

// Only the scheduled tying beat, localized stage directions and their reading
// durations differ. Keep all remaining dialogue lines, fields and graph nodes.
export const withoutSirenStaging = (node: WorldScenarioGraphNode): WorldScenarioGraphNode => {
  if (node.kind === 'wait' && ['od-m7', 'od-c3'].includes(node.id)) return { ...node, description: undefined }
  if (node.kind === 'dialogue' && node.id === 'od-m7-bound-say') {
    return { ...node, lines: node.lines.filter(line => line.id !== 'od-m7-bound-say-tie') }
  }
  if (node.kind === 'dialogue' && node.id === 'od-c3-say') {
    return { ...node, lines: node.lines.map(line => ({ ...line, text: '', durationSeconds: 0 })) }
  }
  if (node.kind === 'action' && node.id === 'od-c3-clue' && node.action.type === 'grant-clue') {
    return { ...node, action: { ...node.action, clue: { ...node.action.clue, text: '' } } }
  }
  return node
}
