import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { WorldScenarioGraphEditor } from '../../../src/components/WorldScenarioGraphEditor'
import { createJourneyWestScenario } from '../../../src/data/worldScenarioJourneyWest'

export function mountCrossLinkGraph() {
  const { world, scenario, additionalScenarios } = createJourneyWestScenario()
  const host = document.createElement('div')
  // Exercise the real editor and story data without a 3D scene behind the graph.
  host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:white;display:grid;grid-template-rows:minmax(0,1fr)'
  document.body.append(host)
  const noop = () => undefined
  createRoot(host).render(createElement(WorldScenarioGraphEditor, {
    scenarios: [scenario!, ...(additionalScenarios ?? [])],
    selectedScenarioId: scenario!.id,
    selectedNodeId: '',
    issuesByScenarioId: {},
    textContext: { zh: true, names: new Map(world.entities.map(entity => [entity.id, entity.name])) },
    entities: world.entities,
    locale: 'zh-CN',
    inspectorOpen: false,
    canContinueStory: false,
    onToggleInspector: noop,
    onContinueStory: noop,
    onSelectNode: noop,
    onOpenNode: noop,
    onSelectScenario: noop,
    onChangeScenarioGraph: noop,
    onUpdateScenarioGroups: noop,
    onMoveScenarioLane: noop,
    onResetAllLanesLayout: noop,
    onAddScenario: noop,
    onRenameScenario: noop,
    onToggleScenarioEnabled: noop,
    onRestartScenario: noop,
    onDuplicateScenario: noop,
    onDeleteScenario: noop,
  }))
}
