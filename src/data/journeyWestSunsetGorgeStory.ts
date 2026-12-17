import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { afterSeconds, enters, hasClue, passedAtLeast, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioCondition, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** Both reports are useful at White Cloud Post. This journey log must not
 * replace the main Journey ending when the western branch comes to rest. */
export function buildJourneyWestSunsetGorgeStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const p = anchors.find(point => point.id === 'xy-atlas-sunset-' + key)
    if (p?.y === undefined) throw new Error('Missing Sunset Gorge landing: ' + key)
    return { ...p, y: p.y }
  }
  const inlet = at('east'), outlet = at('west')
  const district: WorldScenarioArea = {
    id: 'xy-sunset-story-district', name: t('落霞峡', 'Sunset Gorge'),
    shape: { kind: 'box', minX: outlet.x, maxX: inlet.x, minZ: inlet.z - 43, maxZ: inlet.z + 43 },
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-sunset-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const ford = site('ford', '落霞石渡', 'Stone ford')
  const foot = site('foot', '望星阶下', 'Foot of the star stairs')
  const fork = site('tea-fork', '茶棚岔口', 'Tea shelter fork')
  const stars = site('stars', '望星台', 'Star balcony')
  const weather = site('weather', '候雨亭', 'Weather shelter')
  const guards: WorldScenarioCondition[] = [
    hasClue(E.tang, 'xy-clue-true-fan'),
    passedAtLeast('xy-main-journey', 'xy-m12-hide-fire', 1),
    { type: 'visibility', visible: false, target: { kind: 'structure', id: 'struct-fire-wall' } },
  ]
  const visit = (area: WorldScenarioArea) => {
    const here: WorldScenarioCondition = { type: 'in-area', entityId: E.wukong, areaId: area.id }
    const ready = { mode: 'all' as const, conditions: [...guards, here] }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'all', conditions: guards },
      readyWhen: ready, cancelWhen: { ...ready, negate: true },
    })
  }
  const g = scenarioGraph()
  const walk = (id: string, zh: string, en: string, place: WorldScenarioArea) =>
    g.wait(id, { arrive: { label: t(zh, en), value: visit(place) } })
  const arm = g.wait('sunset-arm', {
    enter: { ...afterSeconds(0), readyWhen: {
      mode: 'all', conditions: [...guards, { type: 'in-area', entityId: E.wukong, areaId: district.id }],
    } },
  })
  const tea = walk('sunset-tea', '支线 · 到茶棚岔口', 'Optional · Find the tea shelter fork', fork)
  const meet = walk('sunset-meet', '循溪到落霞石渡', 'Follow the creek to the stone ford', ford)
  const memory = g.check('sunset-remembers-relay', { known: [hasClue(E.wukong, 'xy-clue-high-pass-relay')] })
  const choice = g.wait('sunset-choice', {
    stars: { label: t('过渡到望星阶下', 'Cross to the foot of the star stairs'), value: visit(foot) },
    weather: { label: t('折回茶棚岔口查雨信', 'Return to the tea fork for the rain report'), value: visit(fork) },
  })
  const ascend = walk('sunset-ascend', '登台辨星，记下西路方向', 'Climb to the balcony and note the westward bearing', stars)
  const report = walk('sunset-shelter', '走到亭中看候雨记号', 'Check the rain marks at the shelter', weather)
  g.chain(g.start('sunset-start'), arm)
  g.link(g.port(arm, 'enter'), tea)
  g.link(g.port(tea, 'arrive'), meet)
  g.link(g.port(meet, 'arrive'), memory)
  const context = (key: string, zh: string, en: string) => g.chain(g.port(memory, key),
    g.act('sunset-sign-' + key, story(t('落霞峡 · 两种记路法', 'Sunset Gorge · Two ways to mark the road'), t(zh, en))), choice)
  context('known', '高岭留下的路信说，这一带风、水各有变化。石渡旁还有半块空牌：上台认星，或在亭下记雨后哪段路先干。',
    'The High Pass report warns that wind and water change separately here. The ford has a half-empty sign: read the stars above, or note which stretch of path dries first below.')
  context('else', '旧木牌给行旅留着半面空白：天清，到望星台辨方向；云起，在候雨亭记下回旋的雨线。',
    'The old sign still has room for a traveller’s note: check the direction from the star balcony, or read the rain marks at the shelter.')
  g.link(g.port(choice, 'stars'), ascend)
  g.link(g.port(choice, 'weather'), report)
  const finish = (stage: string, alternate: string, zh: string, en: string, clue: string) => g.chain(g.port(stage, 'arrive'),
    g.act('sunset-clue-' + alternate, {
      type: 'grant-clue', entityId: E.wukong,
      clue: { id: 'xy-clue-sunset-' + alternate, text: clue, kind: 'fact', confidence: 1, tags: ['xy-sunset'] },
    }),
    g.act('sunset-log-' + alternate, story(t(zh, en), clue)),
    g.outcome('sunset-end-' + alternate, 'xy-sunset-' + alternate, { lock: true }),
  )
  finish(ascend, 'stars', '落霞峡 · 三星照西', 'Sunset Gorge · Bearings from the stars',
    t('望星台西边三颗星与山鞍成线。悟空把西路在山鞍下方的方向记下来，供白云铺辨路。', 'Three stars line up with the saddle from the west balcony. Wukong records where the road runs below it, for the travellers at White Cloud Post.'))
  finish(report, 'weather', '落霞峡 · 雨脚先收', 'Sunset Gorge · The slower-drying path',
    t('候雨亭的木片背风一面先干。悟空在路信上添了一笔：西行过峡，清早避开贴溪的湿石。', 'The lee side of the shelter’s marker dries first. Wukong adds a note for the western road: avoid the streamside stones early in the morning.'))
  return {
    id: 'xy-side-sunset-gorge', assetId: LONG_ROAD_ID, enabled: true, priority: 13,
    title: t('落霞峡 · 路信余白', 'Sunset Gorge · Space on the road sign'),
    description: t('过火后走进峡里，再选登台认路或去候雨亭记水气。', 'Enter the gorge after the fire clears, then choose the star balcony or the weather shelter.'),
    castEntityIds: [E.wukong], areas: [district, ford, foot, fork, stars, weather], graph: g.build(), processedEventIds: [],
  }
}
