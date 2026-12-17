import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS } from './worldScenarioJourneyWest'

/**
 * A clue can be learned by ear or by sight. No additional villager to spawn
 * or remote speaker to turn towards; the player chooses by walking. Pass the
 * mounted market's anchors, before the importer relocates the whole scene.
 */
export function buildJourneyWestMarketStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const zh = locale === 'zh-CN'
  const hero = JOURNEY_WEST_ENTITY_IDS.wukong
  function at(key: string) {
    const point = anchors.find(p => p.id === 'xy-atlas-market-' + key)
    if (!point || point.y === undefined) throw new Error('Missing market landing: ' + key)
    return point
  }
  const district: WorldScenarioArea = {
    id: 'xy-market-ward', name: zh ? '晨钟集' : 'Bell Market', waypointY: at('crossing').y,
    shape: { kind: 'box', minX: at('west').x, maxX: at('east').x, minZ: at('north').z, maxZ: at('south').z },
  }
  function site(key: string, name: string): WorldScenarioArea {
    const { x, y, z } = at(key)
    return { id: 'xy-market-' + key, name, shape: { kind: 'circle', x, z, radius: 2 }, waypointY: y }
  }
  const crossing = site('crossing', zh ? '残榜' : 'Torn notice')
  const bell = site('bell', zh ? '听钟台' : 'Bell dais')
  const well = site('well', zh ? '井台' : 'Well court')
  const visit = (area: WorldScenarioArea) => {
    const here: WorldScenarioConditionGroup = {
      mode: 'all', conditions: [{ type: 'in-area', entityId: hero, areaId: area.id }],
    }
    return enters(hero, area.id, {
      // A single in-area condition in an ALL group is a navigation request
      // from anywhere. This side story should only offer actions on site.
      conditions: { mode: 'any', conditions: [{ type: 'in-area', entityId: hero, areaId: district.id }] },
      readyWhen: here, cancelWhen: { ...here, negate: true },
    })
  }
  const g = scenarioGraph()
  const find = g.wait('bell-find', {
    read: { label: zh ? '支线 · 看十字街残榜' : 'Optional · Read the torn notice', value: visit(crossing) },
  }, { title: zh ? '街口残榜' : 'Torn notice' })
  const investigate = g.wait('bell-choose', {
    listen: { label: zh ? '登台听钟' : 'Listen on the dais', value: visit(bell) },
    inspect: { label: zh ? '去井边辨绳结' : 'Inspect the well rope', value: visit(well) },
  }, { title: zh ? '三响之后' : 'After the third stroke' })
  g.chain(g.start('bell-start'), find)
  g.chain(g.port(find, 'read'), g.say('bell-notice', [[hero, zh
    ? '“晨钟三响，莫走……”嘿，偏把路名撕了！北头有口钟，南边井绳上也拴着半张纸。'
    : '“On the third stroke, avoid the…” Hah! Someone tore off the road name. A bell to the north, half a page on the well rope to the south.']]), investigate)
  function resolve(port: string, line: string, title: string, clue: string) {
    const key = 'bell-' + port
    g.chain(g.port(investigate, port),
      g.say(key + '-say', [[hero, line]]),
      g.act(key + '-clue', {
        type: 'grant-clue', entityId: hero,
        clue: { id: 'xy-clue-' + key, text: clue, kind: 'fact', confidence: 1, tags: ['xy-bell-market'] },
      }),
      g.act(key + '-journal', story(title, clue)),
      g.outcome(key + '-end', 'xy-' + key, { title }),
    )
  }
  resolve('listen',
    zh ? '当、当……咚！第三声是桥下的水闸。放水喽，得领师父走高桥！'
      : 'Clang, clang… thud! That third stroke is the sluice under the bridge. Better take Master over the high crossing!',
    zh ? '晨钟集 · 第三声' : 'Bell Market · Third stroke',
    zh ? '晨钟两响，第三响是开闸声。放水时循红桥过溪，莫走浅滩。'
      : 'Two bells, then the sluice opens. Cross the red bridge, not the shallows, when the water rises.')
  resolve('inspect',
    zh ? '“……浅滩。”原来是这两个字。咦，绳上这道红结，恰跟山道上的一模一样。'
      : '“…shallows.” There are the missing words! And this red knot is just like the one on the ridge.',
    zh ? '晨钟集 · 井绳红结' : 'Bell Market · Red knot',
    zh ? '残榜说三响后莫走浅滩。井绳上的红结是寻常水工结，单凭绳结辨不出人。'
      : 'The notice warns against the shallows. The red knot is common among water workers; it identifies no one on its own.')
  return {
    id: 'xy-side-bell-market', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: zh ? '晨钟集 · 半张榜文' : 'Bell Market · Half a Notice',
    description: zh ? '十字街的榜文被风撕去一半。可听钟，也可循井绳找回残页。'
      : 'Wind tore the notice in two. Listen to the bell or follow the well rope to the missing page.',
    priority: 20, enabled: true, castEntityIds: [hero], processedEventIds: [], claimedEventIds: [],
    areas: [district, crossing, bell, well], graph: g.build(),
  }
}
