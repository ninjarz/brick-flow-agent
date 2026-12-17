import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, hasClue, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** Pass the mounted Canal anchors in authoring space, before scene import. */
export function buildJourneyWestCanalStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(item => item.id === 'xy-atlas-canal-' + key)
    if (point?.y === undefined) throw new Error('Missing canal landing: ' + key)
    return { ...point, y: point.y }
  }
  const north = at('north')
  const south = at('south')
  const district: WorldScenarioArea = {
    id: 'xy-canal-story-district', name: t('通济渠', 'Common Waters Canal'),
    shape: { kind: 'box', minX: north.x - 36, maxX: north.x + 36, minZ: north.z, maxZ: south.z },
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-canal-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const board = site('north-bank', '北岸水牌', 'North-bank board')
  const gauge = site('bridge', '桥上水尺', 'Bridge gauge')
  const bank = site('south-bank', '桥南台阶', 'South-bank landing')
  const relief = site('relief', '义灶交接处', 'Relief kitchen')
  const visit = (area: WorldScenarioArea) => {
    const here: WorldScenarioConditionGroup = {
      mode: 'all', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: area.id }],
    }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'any', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: district.id }] },
      readyWhen: here, cancelWhen: { ...here, negate: true },
    })
  }
  const g = scenarioGraph()
  const notice = g.wait('canal-notice', {
    read: { label: t('支线 · 看北岸水牌', 'Optional · Read the north-bank board'), value: visit(board) },
  })
  const climb = g.wait('canal-gauge', {
    read: { label: t('从桥面读水尺', 'Read the gauge from the bridge deck'), value: visit(gauge) },
  })
  const land = g.wait('canal-land', {
    arrive: { label: t('沿廊桥下到南岸', 'Follow the bridge down to the south bank'), value: visit(bank) },
  })
  const deliver = g.wait('canal-relief', {
    report: { label: t('过桥，把水情报给义灶', 'Cross over and report to the relief kitchen'), value: visit(relief) },
  })
  const remembers = g.check('canal-remembers', {
    bell: [hasClue(E.wukong, 'xy-clue-bell-listen')],
    rope: [hasClue(E.wukong, 'xy-clue-bell-inspect')],
  })
  g.chain(g.start('canal-start'), notice)
  g.chain(g.port(notice, 'read'), remembers)
  const context = (port: string, zh: string, en: string) => g.chain(
    g.port(remembers, port), g.act('canal-notice-' + port, story(t('通济渠 · 义灶告示', 'Canal · A note from the relief kitchen'), t(zh, en))), climb,
  )
  context('bell', '晨钟集的第三响果然是放水信号。义灶等着报水位，好决定把取水桶摆在哪一层台阶。',
    'The third stroke really was the sluice signal. The relief kitchen needs the water level to decide where to set its buckets.')
  context('rope', '水牌上也打着那个红结。不是暗号，是水工提醒：别下浅滩，去桥面看水尺。',
    'The same red knot is tied to the board. It isn’t a secret sign: water workers use it to warn people off the shallows. Read the gauge from the bridge.')
  context('else', '义灶木牌：“渡口放水，请走桥。过桥的行人，劳驾看一眼水尺，给南岸报个数。”',
    'The kitchen’s board reads: “Sluice open. Use the bridge. Please read the gauge and pass the level on to the south bank.”')
  const gaugeClue = 'xy-clue-canal-gauge'
  g.chain(g.port(climb, 'read'), g.act('canal-observe', {
    type: 'grant-clue', entityId: E.wukong,
    clue: { id: gaugeClue, text: t('水已经没过了第二道刻痕。', 'Water has covered the second mark.'), kind: 'fact', confidence: 1, tags: ['xy-canal'] },
  }), land)
  g.link(g.port(land, 'arrive'), deliver)
  g.chain(g.port(deliver, 'report'),
    g.act('canal-report', story(t('通济渠 · 把桶挪高一阶', 'Canal · Move the buckets one step higher'),
      t('悟空把水情写在义灶板上，顺手把空桶搬到上一级平台。取水的人不用再踩进漫过石阶的水。', 'Wukong marks the level on the kitchen board and moves the empty buckets up a step. The water carriers won’t have to wade over the flooded stones.'))),
    g.outcome('canal-end', 'xy-canal-relief-ready', { lock: true }),
  )
  return {
    id: 'xy-side-canal', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: t('通济渠 · 第一道水线', 'Canal · The rising water'),
    description: t('看水牌，从桥面读水尺，把确切水位报给义灶。', 'Read the board, check the bridge gauge, and report the level to the relief kitchen.'),
    priority: 18, enabled: true, castEntityIds: [E.wukong], processedEventIds: [], claimedEventIds: [],
    areas: [district, board, gauge, bank, relief], graph: g.build(),
  }
}
