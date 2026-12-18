import type { WorldScenarioGraphNode } from '../src/types/world'

// Only this one localized line differs. Equality still includes both line
// timings and speakers, node and edge identities, the watch clue and trust.
export const withoutWindBagCopy = (node: WorldScenarioGraphNode): WorldScenarioGraphNode =>
  node.kind === 'dialogue' && node.id === 'od-c1-say'
    ? { ...node, lines: node.lines.map(line => line.id === 'od-c1-say-l2' ? { ...line, text: '' } : line) }
    : node
