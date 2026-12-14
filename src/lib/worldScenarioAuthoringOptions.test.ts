import { describe, expect, it } from 'vitest'
import { scenarioCampaignLabels, scenarioTriggerLabel } from './worldScenarioAuthoringOptions'
import { graphNodeKindLabel } from './worldScenarioGraphAuthoring'

describe('story graph authoring labels', () => {
  it('names the interaction event at initiation without renaming wait nodes or command completion', () => {
    expect(scenarioTriggerLabel('interaction', true)).toBe('发起交谈')
    expect(scenarioTriggerLabel('interaction', false)).toBe('Conversation started')
    expect(scenarioTriggerLabel('command-complete', true)).toBe('命令完成')
    expect(graphNodeKindLabel('wait', true)).toBe('等待')
  })

  it.each([
    ['xy-journey-west', '西游记', 'Journey to the West'],
    ['ar-holy-grail', '亚瑟王', 'King Arthur'],
    ['od-odyssey', '奥德赛', 'The Odyssey'],
    ['hp-philosophers-stone', '哈利·波特', 'Harry Potter'],
  ])('labels both the authored and remapped %s group', (id, zh, en) => {
    const remapped = id + '~scenario-a12b34c56d78'
    expect(scenarioCampaignLabels([{ campaignId: id }], true).get(id)).toBe(zh)
    expect(scenarioCampaignLabels([{ campaignId: remapped }], false).get(remapped)).toBe(en)
  })

  it('keeps distinct imported groups and custom titles, without conflating standalone lanes', () => {
    const ids = ['xy-journey-west~scenario-first', 'xy-journey-west~scenario-second~scenario-reimport']
    const lanes = [ids[0], ids[0], undefined, ids[1], '桥南~春日~campaign-abc', '__proto__', '__standalone__']
      .map(campaignId => ({ campaignId }))
    const labels = scenarioCampaignLabels(lanes, true)
    expect([...labels]).toEqual([
      [ids[0], '西游记'], [ids[1], '西游记 · 2'], ['桥南~春日~campaign-abc', '桥南~春日'],
      ['__proto__', '__proto__'], ['__standalone__', '__standalone__'],
    ])
    expect(lanes[3].campaignId).toBe(ids[1])
  })
})
