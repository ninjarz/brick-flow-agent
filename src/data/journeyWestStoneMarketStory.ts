import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { afterSeconds, enters, hasClue, passedAtLeast, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioCondition, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** The western market is a quiet post-fire continuation. Archival clues
 * enrich the ledger scene but do not make the eastern detours mandatory. */
export function buildJourneyWestStoneMarketStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(item => item.id === 'xy-stone-' + key)
    if (point?.y === undefined) throw new Error('Missing Stone Market landing: ' + key)
    return { ...point, y: point.y }
  }
  const entry = at('entry'), exit = at('exit')
  const district: WorldScenarioArea = {
    id: 'xy-stone-story-district', name: t('石桥市', 'Stone Bridge Market'),
    shape: { kind: 'box', minX: exit.x, maxX: entry.x, minZ: entry.z - 42, maxZ: entry.z + 42 },
  }
  // The Refuge quest credits arrival at the near edge of Farewell Stone,
  // just east of this seam. Join the guides on the shared paved approach
  // instead of making the player find two more steps with no goal.
  const approach: WorldScenarioArea = {
    id: 'xy-stone-story-approach', name: t('送行石西道', 'Road by the farewell stone'),
    shape: {
      kind: 'box', minX: entry.x, maxX: entry.x + 2, minZ: entry.z - 2, maxZ: entry.z + 2,
      minY: entry.y - .16, maxY: entry.y + .16,
    },
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-stone-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const east = site('east-bank', '东岸路口', 'East-bank junction')
  const scale = site('weights', '石秤棚', 'Weigh shelter')
  const bridge = site('bridge', '石桥拱顶', 'Stone-bridge crown')
  const west = site('west-bank', '西岸缓坡', 'West-bank slope')
  const square = site('square', '西岸集市', 'Market square')
  const ledger = site('ledger', '公示簿', 'Public ledger')
  const gate = site('gate', '西门值房', 'West gate lodge')
  const prerequisites: WorldScenarioCondition[] = [
    hasClue(E.tang, 'xy-clue-true-fan'),
    passedAtLeast('xy-main-journey', 'xy-m12-hide-fire', 1),
    { type: 'visibility', visible: false, target: { kind: 'structure', id: 'struct-fire-wall' } },
  ]
  function visit(area: WorldScenarioArea) {
    const here: WorldScenarioCondition = { type: 'in-area', entityId: E.wukong, areaId: area.id }
    const arrive: WorldScenarioConditionGroup = { mode: 'all', conditions: [...prerequisites, here] }
    return enters(E.wukong, area.id, {
      readyWhen: arrive,
      cancelWhen: { ...arrive, negate: true },
      conditions: { mode: 'all', conditions: prerequisites },
    })
  }
  const g = scenarioGraph()
  const go = (id: string, zh: string, en: string, area: WorldScenarioArea) =>
    g.wait(id, { walk: { label: t(zh, en), value: visit(area) } })
  const greet = go('stone-arrive', '支线 · 到东岸看石市告示', 'Optional · Read the east-bank notice', east)
  const weigh = go('stone-weigh', '到石秤棚查旧砣', 'Examine the old weights', scale)
  const road = go('stone-return-east', '循原路回东岸桥头', 'Return to the east bridgehead', east)
  const rise = go('stone-rise', '走上石桥查看赈粮车板', 'Climb the bridge and check the relief-cart board', bridge)
  const land = go('stone-land', '下石桥，到西岸缓坡', 'Descend to the west bank', west)
  const plaza = go('stone-plaza', '穿过西岸到集市路口', 'Cross to the market square', square)
  const post = go('stone-post', '到公示簿核对净粮', 'Check the net grain against the public ledger', ledger)
  const leaveSquare = go('stone-back-square', '回到集市路口', 'Return to the market square', square)
  const leave = go('stone-leave', '从西门值房继续上路', 'Continue from the west gate', gate)
  const next = (id: string) => g.port(id, 'walk')

  const open = g.wait('stone-after-fire', {
    clear: { ...afterSeconds(0), readyWhen: { mode: 'all', conditions: prerequisites } },
  })
  const arm = g.wait('stone-enter-district', {
    enter: { ...afterSeconds(0), readyWhen: { mode: 'any', conditions: [district, approach].map(
      area => ({ type: 'in-area', entityId: E.wukong, areaId: area.id }),
    ) } },
  })
  g.chain(g.start('stone-start'), open)
  g.link(g.port(open, 'clear'), arm)
  g.link(g.port(arm, 'enter'), greet)
  g.chain(next(greet), g.act('stone-notice', story(t('石桥市 · 少的不是粮', 'Stone Bridge Market · The missing grain'),
    t('桥头写着：义仓少了两筐粮。来送粮的说自己称够了。先去石秤棚看旧砣，再到桥上核对车板。', 'The relief store is two baskets short, but the carters say they weighed the full delivery. Check the old weights, then the cart board on the bridge.'))), weigh)
  g.chain(next(weigh), g.act('stone-weigh-note', story(t('石桥市 · 空筐也上了秤', 'Stone Bridge Market · The baskets were weighed too'),
    t('秤旁的木牌写着“连筐”。旧砣没错，空筐没扣重。还要核对车板，免得错怪挑夫。', 'The sign says “with baskets.” The old weights are true; the empty baskets were never deducted. Check the cart board before blaming the porters.'))), road)
  g.chain(next(road), rise)
  g.chain(next(rise), g.act('stone-bridge-clue', {
    type: 'grant-clue', entityId: E.wukong,
    clue: { id: 'xy-clue-stone-weights', kind: 'fact', confidence: 1, tags: ['xy-stone'], text: t('车板登记的是连筐重量，挑夫交接没有少记。', 'The cart board recorded gross weight, including the baskets. The porters’ handoff was complete.') },
  }), land)
  g.chain(next(land), plaza)
  g.chain(next(plaza), post)
  const context = g.check('stone-route-slip', {
    remembered: { mode: 'any', conditions: [
      hasClue(E.wukong, 'xy-clue-script-archive'), hasClue(E.wukong, 'xy-clue-script-print'),
    ] },
  })
  g.chain(next(post), context)
  const journal = (port: string, zh: string, en: string) => g.chain(g.port(context, port),
    g.act('stone-ledger-' + port, story(t('石桥市 · 公示簿重开', 'Stone Bridge Market · A corrected ledger'), t(zh, en))),
    leaveSquare,
  )
  journal('remembered', '路引让悟空找到秤棚，车板上的“连筐”让他找出差额。公示簿补发两筐，今日起分开记筐重和净粮。',
    'The route slip led Wukong to the scales; the cart board explained the discrepancy. The ledger releases two more baskets and records tare and net weight separately.')
  journal('else', '东岸旧砣和车板都没错。公示簿从今日起分开记筐重、净粮，义仓补发两筐，挑夫不用赔。',
    'The east-bank weights and the cart board were both right. From today the ledger records tare and net grain separately. The store releases two more baskets; the porters owe nothing.')
  g.chain(next(leaveSquare), leave)
  g.chain(next(leave), g.outcome('stone-complete', 'xy-stone-ledger-corrected', { lock: true }))
  return {
    id: 'xy-side-stone-market', assetId: LONG_ROAD_ID, enabled: true, priority: 14,
    title: t('石桥市 · 两筐粮', 'Stone Bridge Market · Two baskets'),
    description: t('过火焰山后，到石桥两岸核对秤砣和车板，为义仓找回缺粮。', 'After the fire pass, compare the weights and the cart board on both banks and account for the relief store’s missing grain.'),
    castEntityIds: [E.wukong], areas: [district, approach, east, scale, bridge, west, square, ledger, gate],
    graph: g.build(), processedEventIds: [],
  }
}
