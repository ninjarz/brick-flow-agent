import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** Anchors must be mounted in authoring space. Walk each landing in order so
 * the route does not ask a follower to solve two different stair runs at once. */
export function buildJourneyWestScriptoriumStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(item => item.id === 'xy-atlas-script-' + key)
    if (point?.y === undefined) throw new Error('Missing scriptorium landing: ' + key)
    return { ...point, y: point.y }
  }
  const south = at('south')
  const district: WorldScenarioArea = {
    id: 'xy-script-story-district', name: t('松烟经院', 'Pine Ink Scriptorium'),
    shape: { kind: 'box', minX: south.x - 40, maxX: south.x + 40, minZ: south.z - 44, maxZ: south.z },
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-script-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const foot = site('foot', '经院台阶前', 'Scriptorium steps')
  const ink = site('ink', '洗墨庭', 'Drying court')
  const stage = site('stage', '经楼阶口', 'Archive steps')
  const west = site('west', '西廊转角', 'West passage')
  const library = site('library', '经楼书案', 'Archive desk')
  const press = site('press', '印坊版台', 'Print bench')
  function visit(area: WorldScenarioArea) {
    const here: WorldScenarioConditionGroup = {
      mode: 'all', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: area.id }],
    }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'any', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: district.id }] },
      readyWhen: here, cancelWhen: { ...here, negate: true },
    })
  }
  const g = scenarioGraph()
  const land = g.wait('script-land', { arrive: { label: t('支线 · 到经院台阶前', 'Optional · Approach the scriptorium steps'), value: visit(foot) } })
  const enter = g.wait('script-enter', { read: { label: t('上洗墨庭看残页', 'Read the torn page in the ink court'), value: visit(ink) } })
  const choice = g.wait('script-choice', {
    archive: { label: t('去经楼阶口，查旧路图', 'Take the archive steps to check the old map'), value: visit(stage) },
    print: { label: t('从西廊去印坊，补半页', 'Take the west passage to restore the page'), value: visit(west) },
  })
  g.chain(g.start('script-start'), land)
  g.chain(g.port(land, 'arrive'), enter)
  g.chain(g.port(enter, 'read'), g.act('script-read', story(
    t('松烟经院 · 缺角的路引', 'Pine Ink Scriptorium · A torn route slip'),
    t('洗墨庭上压着张破损的路引。上经楼可以核准路线，去印坊可以补印缺的那一角。',
      'A torn route slip is weighted down in the ink court. The archive can verify the route, while the print room can restore the missing corner.'),
  )), choice)
  function branch(id: 'archive' | 'print', area: WorldScenarioArea, label: string, title: string, finding: string) {
    const finish = g.wait('script-' + id + '-finish', { read: { label, value: visit(area) } })
    g.chain(g.port(choice, id), finish)
    g.chain(g.port(finish, 'read'),
      g.act('script-' + id + '-clue', { type: 'grant-clue', entityId: E.wukong,
        clue: { id: 'xy-clue-script-' + id, text: finding, kind: 'fact', confidence: 1, tags: ['xy-script'] } }),
      g.act('script-' + id + '-record', story(title, finding)),
      g.outcome('script-' + id + '-end', 'xy-script-' + id, { lock: true }),
    )
  }
  branch('archive', library, t('到书案核对路图', 'Compare the old map at the archive desk'),
    t('松烟经院 · 旧图新注', 'Pine Ink Scriptorium · A note on the old map'),
    t('经楼旧图与路引对得上：石市入口看秤棚，送行石以西沿正路走。', 'The archive map confirms the route slip: look for the weigh shelter at the Stone Market entrance, and take the main road west of the farewell stone.'))
  branch('print', press, t('到印坊补印缺角', 'Restore the torn corner at the print bench'),
    t('松烟经院 · 两份路引', 'Pine Ink Scriptorium · Two route slips'),
    t('悟空补印两张：一张收好，一张压回洗墨庭。后来的行人也能照图辨清石市路口。', 'Wukong prints two copies: one to carry and one to leave in the ink court so the next travellers can find the Stone Market junction.'))
  return {
    id: 'xy-side-scriptorium', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: t('松烟经院 · 缺角的路引', 'Pine Ink Scriptorium · A torn route slip'),
    description: t('在经楼查图，或去印坊补印。两条路都会留下线索。', 'Check the archive map or restore the missing part of the print. Each route leaves a clue.'),
    priority: 17, enabled: true, castEntityIds: [E.wukong], processedEventIds: [], claimedEventIds: [],
    areas: [district, foot, ink, stage, west, library, press], graph: g.build(),
  }
}
