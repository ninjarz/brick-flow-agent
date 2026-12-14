import { createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { WorldScenarioGraphInspector } from '../../../src/components/WorldScenarioGraphInspector'
import { createJourneyWestScenario } from '../../../src/data/worldScenarioJourneyWest'

export function mountDialogueInspector(nodeId = 'xy-m1-say') {
  const { world, scenario } = createJourneyWestScenario()
  const authoredNode = scenario?.graph.nodes.find(node => node.id === nodeId)
  if (!scenario || !authoredNode) throw new Error(`Journey West node is missing: ${nodeId}`)
  const host = document.createElement('div')
  host.id = 'inspector-fixture'
  host.className = 'scenario-editor scenario-editor-studio'
  host.style.cssText = 'position:fixed;inset:8px auto auto 8px;z-index:99999;background:white;width:470px;height:640px'
  document.body.append(host)
  const context = { zh: true, entities: world.entities, structures: [], bricks: [], areas: scenario.areas ?? [], scenarios: [scenario] }
  const noop = () => undefined
  function Fixture() {
    const [node, setNode] = useState(authoredNode!)
    return createElement('aside', { className: 'scenario-studio-inspector', style: { gridColumn: 2, display: 'block' } },
      createElement('div', { className: 'scenario-inspector-body', style: { height: '100%' } },
        createElement(WorldScenarioGraphInspector, {
          scenario: scenario!, node, onChange: setNode, context, tokens: [], issues: [], runCount: 0,
          onDelete: noop, onDuplicate: noop,
        }),
      ),
    )
  }
  createRoot(host).render(createElement(Fixture))
}
