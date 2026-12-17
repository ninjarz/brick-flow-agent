import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

export function buildJourneyWestReedFerryStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(p => p.id === 'xy-reed-' + key)
    if (!point || point.y === undefined) throw new Error('Missing Reed Ferry landing: ' + key)
    return { ...point, y: point.y }
  }
  const north = at('north')
  const district: WorldScenarioArea = {
    id: 'xy-reed-story-district', name: t('芦浜渡', 'Reed Ferry'),
    shape: { kind: 'box', minX: north.x - 42, maxX: north.x + 42, minZ: north.z, maxZ: at('south').z },
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-reed-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1.1, maxX: x + 1.1, minZ: z - 1.1, maxZ: z + 1.1, minY: y - .16, maxY: y + .16 },
    }
  }
  const customs = site('north-cross', '验货路口', 'Customs junction')
  const fish = site('fish', '干鱼栈', 'Dried fish hall')
  const toll = site('toll', '签筹房', 'Tally house')
  const northBridge = site('north-bridge', '鱼梁渡桥', 'Fishweir bridge')
  const island = site('island', '柳湾中洲', 'Willow island')
  const southBridge = site('south-bridge', '双桩桥', 'Twin-pile bridge')
  const quay = site('south-cross', '南埠', 'South quay')
  const g = scenarioGraph()
  const visit = (area: WorldScenarioArea) => {
    const here: WorldScenarioConditionGroup = {
      mode: 'all', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: area.id }],
    }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'any', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: district.id }] },
      readyWhen: here, cancelWhen: { ...here, negate: true },
    })
  }
  const step = (id: string, zh: string, en: string, place: WorldScenarioArea) =>
    g.wait(id, { arrive: { label: t(zh, en), value: visit(place) } })
  const entry = step('reed-entry', '支线 · 看验货路口的空签', 'Optional · Read the empty cargo slips', customs)
  const choice = g.wait('reed-choice', {
    fish: { label: t('到鱼栈核对鱼篓', 'Check the creels at the fish hall'), value: visit(fish) },
    tally: { label: t('到签筹房核对木签', 'Compare the tally slips'), value: visit(toll) },
  })
  const back = step('reed-return', '回验货路口', 'Return to the customs junction', customs)
  const cross1 = step('reed-cross-north', '上鱼梁渡桥', 'Step onto Fishweir Bridge', northBridge)
  const rest = step('reed-island', '下桥到柳湾中洲', 'Descend to Willow Island', island)
  const cross2 = step('reed-cross-south', '上双桩桥', 'Cross the second channel on Twin-pile Bridge', southBridge)
  const result = step('reed-quay', '到南埠把签送还', 'Hand over the slips at the south quay', quay)
  const did = (node: string) => g.port(node, 'arrive')
  g.chain(g.start('reed-start'), entry)
  g.chain(did(entry), g.act('reed-read', story(t('芦浜渡 · 空着的两道签', 'Reed Ferry · Two blank slips'),
    t('风把验货棚的两道签吹散了。干鱼栈有系篓的绳头，签筹房有留存的底签，任选一边核对，再从双桥把消息捎到南埠。',
      'Wind scattered two cargo slips. The fish hall keeps the creel ties; the tally house has the counterfoils. Check either one and carry the news over both bridges.'))), choice)
  for (const port of ['fish', 'tally'] as const) {
    const note = port === 'fish'
      ? t('鱼篓上的粗白绳对得上底记，两个篓子都该下在南埠。', 'The creels’ white ties match the record. Both baskets belong on the south quay.')
      : t('木签底记各有一划，南埠这一趟该收到两篓鱼。', 'Each counterfoil has one stroke: two creels were due at the south quay.')
    g.chain(g.port(choice, port), g.act('reed-clue-' + port, {
      type: 'grant-clue', entityId: E.wukong,
      clue: { id: 'xy-clue-reed-' + port, text: note, kind: 'fact', confidence: 1, tags: ['xy-reed'] },
    }), back)
  }
  g.chain(did(back), cross1)
  g.chain(did(cross1), rest)
  g.chain(did(rest), cross2)
  g.chain(did(cross2), result)
  g.chain(did(result), g.act('reed-record', story(t('芦浜渡 · 两桥之后', 'Reed Ferry · After both bridges'),
    t('中洲的柳影落在水上。到南埠时，验货人把两道签夹回竹筐：这一趟，谁也没少送一篓。',
      'Willow shadows lie across the island channel. At the south quay the slips go back on their creels: neither of the boat hands left a basket short.'))),
    g.outcome('reed-end', 'xy-reed-ferry-accounted', { lock: true }))
  return {
    id: 'xy-side-reed-ferry', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: t('芦浜渡 · 夹回两道签', 'Reed Ferry · Return the two slips'),
    description: t('查鱼篓或木签，再沿两座桥步行至南埠。', 'Check the fish creels or counterfoils, then walk across both bridges to the south quay.'),
    priority: 15, enabled: true, castEntityIds: [E.wukong], areas: [district, customs, fish, toll, northBridge, island, southBridge, quay],
    graph: g.build(), processedEventIds: [],
  }
}
