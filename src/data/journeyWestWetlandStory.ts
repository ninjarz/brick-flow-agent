import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, hasClue, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

export function buildJourneyWestWetlandStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(item => item.id === 'xy-atlas-wetland-' + key)
    if (point?.y === undefined) throw new Error('Missing wetland landing: ' + key)
    return { ...point, y: point.y }
  }
  const { x, z } = at('north')
  const district: WorldScenarioArea = {
    id: 'xy-wetland-story-district', name: t('行香泽', 'Pilgrim Wetland'),
    shape: { kind: 'box', minX: x - 38, maxX: x + 38, minZ: z, maxZ: at('south').z },
  }
  const site = (key: string, cn: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-wetland-story-' + key, name: t(cn, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1.1, maxX: x + 1.1, minZ: z - 1.1, maxZ: z + 1.1, minY: y - .16, maxY: y + .16 },
    }
  }
  const road = site('north-fork', '泽北高埂', 'Raised north path')
  const willow = site('willow', '西埂柳荫', 'Willow turn')
  const marker = site('marker', '旧水痕碑', 'Old flood marker')
  const slip = site('slip', '东岸窄埂', 'East-bank fork')
  const turn = site('refuge-turn', '留宿棚转角', 'Shelter turn')
  const hut = site('hut', '留宿棚', 'Travellers’ shelter')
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
  const start = g.wait('wetland-fork', {
    read: { label: t('支线 · 登高埂看指路木牌', 'Optional · Read the sign on the raised path'), value: visit(road) },
  })
  const recalls = g.check('wetland-recognises-gauge', {
    measured: [hasClue(E.wukong, 'xy-clue-canal-gauge')],
  })
  const choice = g.wait('wetland-choice', {
    marker: { label: t('西行到栈道柳荫', 'Follow the west path to the willow turn'), value: visit(willow) },
    hut: { label: t('沿高埂转到东岸', 'Keep to the raised path and turn east'), value: visit(slip) },
  })
  const readMarker = g.wait('wetland-marker', {
    arrive: { label: t('从柳荫沿西栈道查水痕', 'Follow the west boardwalk to check the flood mark'), value: visit(marker) },
  })
  const eastTurn = g.wait('wetland-turn', {
    arrive: { label: t('沿东岸高埂走到棚角', 'Follow the raised east path to the shelter turn'), value: visit(turn) },
  })
  const settle = g.wait('wetland-hut', {
    arrive: { label: t('沿东埂到棚下补路签', 'Follow the east bank and repair the shelter signs'), value: visit(hut) },
  })
  g.chain(g.start('wetland-start'), start)
  g.link(g.port(start, 'read'), recalls)
  function context(port: string, zh: string, en: string) {
    g.chain(g.port(recalls, port), g.act('wetland-read-' + port, story(t('行香泽 · 泽北木牌', 'Pilgrim Wetland · North path sign'), t(zh, en))), choice)
  }
  context('measured', '上游水尺已过第二道。旧水痕碑在西边，东边留宿棚的路签也被潮打掉了几块。',
    'The canal gauge passed the second mark. The old flood marker is west; some of the shelter signs washed away to the east.')
  context('else', '北埂的木牌上画着两条路：西边有记水痕的石碑，东边有供行人躲雨的棚子。',
    'The sign shows two routes: a stone flood marker to the west and a shelter for wet travellers to the east.')
  function finish(from: ReturnType<typeof g.port>, id: string, zh: string, en: string, note: string) {
    g.chain(from, g.act('wetland-clue-' + id, {
      type: 'grant-clue', entityId: E.wukong,
      clue: { id: 'xy-clue-wetland-' + id, text: note, kind: 'fact', confidence: 1, tags: ['xy-wetland'] },
    }), g.act('wetland-note-' + id, story(t(zh, en), note)),
    g.outcome('wetland-end-' + id, 'xy-wetland-' + id, { lock: true }))
  }
  g.link(g.port(choice, 'marker'), readMarker)
  finish(g.port(readMarker, 'arrive'), 'marks', '行香泽 · 新旧水痕', 'Pilgrim Wetland · Old and new marks',
    t('悟空描下石碑的新旧水线，在湿木尽头替后来人画了折回高埂的记号。', 'Wukong traces the old and new levels and marks the turn back toward the raised path for later travellers.'))
  g.link(g.port(choice, 'hut'), eastTurn)
  g.link(g.port(eastTurn, 'arrive'), settle)
  finish(g.port(settle, 'arrive'), 'shelter', '行香泽 · 棚下路签', 'Pilgrim Wetland · Shelter signs',
    t('悟空拾回两块木签，把到渡板和留宿棚的方向重新系在梁柱上。', 'Wukong retrieves two wooden signs and ties them back up to mark the landing and the shelter.'))
  return {
    id: 'xy-side-wetland', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: t('行香泽 · 水退留路', 'Pilgrim Wetland · Leaving a trail'),
    description: t('沿高埂查水痕，或去东边棚下补路签。', 'Check the old flood mark or restore the shelter signs on the east bank.'),
    priority: 16, enabled: true, castEntityIds: [E.wukong], processedEventIds: [], claimedEventIds: [],
    areas: [district, road, willow, marker, slip, turn, hut], graph: g.build(),
  }
}
