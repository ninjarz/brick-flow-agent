import { createOdysseyScenario } from '../../../src/data/worldScenarioOdyssey'

export function importOdysseyCastForNameplates() {
  const { id, plan, world } = createOdysseyScenario()
  // Use the real opening cast and hidden-target list, but strip out the map and
  // graph so a software renderer can verify the nameplate setting by itself.
  const base = plan.bricks[0]
  const draft = {
    plan: {
      id: plan.id, title: plan.title, prompt: '', source: 'template-local',
      bricks: [base], steps: [{ id: 'base', title: 'Base', description: '', brickIds: [base.id] }],
    },
    world: { ...world, scenarioAssetId: id, hiddenTargets: world.hiddenTargets.filter(target => target.kind === 'entity') },
    prompt: '',
  }
  const transfer = new DataTransfer()
  transfer.items.add(new File([JSON.stringify(draft)], 'odyssey-cast.json', { type: 'application/json' }))
  window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
}
