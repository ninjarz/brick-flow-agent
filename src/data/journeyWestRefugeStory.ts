import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, hasClue, passedAtLeast, scenarioGraph } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioCondition, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** A quiet epilogue, not a new ending or an NPC escort. The regular campaign
 * stops its other storylines on an ending; this separate lane can stay open.
 * No playback token should preempt the primary ending in the Story Dock. */
export function buildJourneyWestRefugeStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const zh = locale === 'zh-CN'
  const t = (cn: string, en: string) => zh ? cn : en
  const area = (key: string, cn: string, en: string): WorldScenarioArea => {
    const point = anchors.find(p => p.id === 'xy-refuge-' + key)
    if (point?.y === undefined) throw new Error('Missing refuge landing: ' + key)
    const { x, y, z } = point
    // The spring is above a field. Traversing the floor underneath it
    // does not count as collecting water.
    return {
      id: 'xy-refuge-story-' + key, name: t(cn, en), waypointY: y,
      shape: {
        kind: 'box', minX: x - 1.25, maxX: x + 1.25, minZ: z - 1.25, maxZ: z + 1.25,
        minY: Math.max(0, y - .15), maxY: y + .15,
      },
    }
  }
  const sign = area('eastern-fork', '茶旗路口', 'Tea banner fork')
  const spring = area('spring', '甘泉取水处', 'Spring catchment')
  const inn = area('inn', '歇脚茶案', 'Pilgrims’ tea table')
  const exit = area('exit', '送行石', 'Farewell stone')
  const gate: WorldScenarioCondition[] = [
    hasClue(E.tang, 'xy-clue-true-fan'),
    passedAtLeast('xy-main-journey', 'xy-m12-hide-fire', 1),
    { type: 'visibility', visible: false, target: { kind: 'structure', id: 'struct-fire-wall' } },
  ]
  const visit = (point: WorldScenarioArea) => {
    const stillHere: WorldScenarioCondition = { type: 'in-area', entityId: E.wukong, areaId: point.id }
    return enters(E.wukong, point.id, {
      conditions: { mode: 'all', conditions: gate },
      readyWhen: { mode: 'all', conditions: [...gate, stillHere] },
      cancelWhen: { mode: 'all', negate: true, conditions: [...gate, stillHere] },
    })
  }
  const g = scenarioGraph()
  const begin = g.wait('refuge-find', {
    go: { label: t('支线 · 到茶旗路口歇脚', 'Optional · Rest at the tea banner'), value: visit(sign) },
  }, { title: t('火后歇脚', 'Rest after the fire') })
  const choose = g.wait('refuge-choose', {
    water: { label: t('沿田埂到泉眼汲水', 'Take the terrace path to the spring'), value: visit(spring) },
    meal: { label: t('到茶寮取一份热饭', 'Pick up a hot meal at the tea house'), value: visit(inn) },
  }, { title: t('带什么上路？', 'What to take on the road?') })
  g.chain(g.start('refuge-start'), begin)
  g.chain(g.port(begin, 'go'), g.act('refuge-sign', {
    type: 'add-story', title: t('甘霖驿 · 两碗热气', 'First Rain Refuge · Two bowls'),
    body: t('雨停了，火后的石阶还冒着热气。茶旗后挂着木牌：“空水囊往北装满；饿了，进南边茶寮。请给后来的行路人也留一份。”',
      'Rain has passed, but steam still rises from the steps. A wooden sign reads: “Fill empty flasks at the spring north of here. If you’re hungry, try the tea house south of the road. Please leave a share for the next traveller.”'),
    characterIds: [E.wukong],
  }), choose)

  // From inside the tea house, the direct route west can hit its posts.
  // The main road (via the door we arrived through) is a clear return.
  const returnToRoad = g.wait('refuge-return-road', {
    arrive: { label: t('带着热饭回茶旗路口', 'Bring the meal back to the tea banner'), value: visit(sign) },
  }, { title: t('回到驼道', 'Back to the caravan road') })
  const farewell = g.wait('refuge-farewell-wait', {
    arrive: { label: t('走到送行石，给后来人留一份', 'Leave a share at the farewell stone'), value: visit(exit) },
  }, { title: t('送行石', 'Farewell stone') })
  const collectedWater = 'xy-clue-refuge-water'
  function collect(port: string, clueId: string, cn: string, en: string, recovery: number, next: string) {
    g.chain(g.port(choose, port), g.acts('refuge-' + port, [
      { type: 'set-health', entityId: E.wukong, mode: 'heal', value: recovery },
      { type: 'grant-clue', entityId: E.wukong,
        clue: { id: clueId, text: t(cn, en), kind: 'fact', confidence: 1, tags: ['xy-refuge'] } },
    ]), next)
  }
  collect('water', collectedWater, '梳开堵在泉眼的落叶，灌好两囊甘泉。', 'Clear the leaves from the spring and fill two flasks.', 30, farewell)
  collect('meal', 'xy-clue-refuge-meal', '茶寮拨了两份热谷饭，一份路上吃，一份有干净叶子包着。', 'The tea house sets out two servings of hot grain, one to eat and one wrapped to go.', 15, returnToRoad)
  g.link(g.port(returnToRoad, 'arrive'), farewell)
  const choice = g.check('refuge-keepsake', { water: [hasClue(E.wukong, collectedWater)] })
  g.chain(g.port(farewell, 'arrive'), choice)
  const finish = (branch: 'water' | 'else', id: string, title: string, body: string) => {
    g.chain(g.port(choice, branch),
      g.act('refuge-note-' + id, { type: 'add-story', title, body, characterIds: [E.wukong] }),
      g.outcome('refuge-end-' + id, 'xy-refuge-' + id, { title, lock: true }),
    )
  }
  finish('water', 'water-left', t('甘霖驿 · 石下清泉', 'First Rain Refuge · A flask of spring water'),
    t('悟空在送行石的阴凉处留下一囊甘泉，又摆三粒白石指向泉眼。渴了的人不必再爬炙热的山坡找水。',
      'Wukong leaves a flask of cool water under the farewell stone and lays three pale pebbles pointing back to the spring. The next traveller won’t have to search the hot slopes for water.'))
  finish('else', 'meal-left', t('甘霖驿 · 叶包热饭', 'First Rain Refuge · A hot meal in leaves'),
    t('悟空把热饭压在送行石下，给灶边的木牌添了一道记号。等下一队旅人归来，这炉火还会再旺一次。',
      'Wukong tucks the leaf-wrapped meal under the farewell stone and marks the board by the stove. When the next party comes through, there will be a reason to light the fire again.'))

  return {
    id: 'xy-side-refuge', assetId: LONG_ROAD_ID, enabled: true, priority: 15,
    title: t('甘霖驿 · 给后来人', 'First Rain Refuge · For Those Who Follow'),
    description: t('火焰山通路之后，去驿站汲水或吃饭，再留一份给后来人。', 'When the pass is clear, go for spring water or a hot meal and leave something for the next traveller.'),
    castEntityIds: [E.wukong], areas: [sign, spring, inn, exit],
    graph: g.build(), processedEventIds: [],
  }
}
