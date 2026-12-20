import type { WorldScenarioAsset } from '../types/worldScenario'

export const sceneSummary = ({ id, title, category, description, plan, world }: WorldScenarioAsset) => ({
  id, title, category, description, prompt: plan.prompt,
  parts: plan.bricks.length, characters: world.entities.length, chapters: world.narrative.stories.length,
})
