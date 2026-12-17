import { afterSeconds, enters, hasClue, passedAtLeast, scenarioGraph } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioCondition, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID, type LongRoadDistrict } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** A small closing act for the added road, not a replacement for the
 * canonical Journey ending. Notes depend on what the player actually saw. */
export function buildJourneyWestTerminusStory(
  locale: Locale, mounted: Pick<LongRoadDistrict, 'anchors' | 'routes'>,
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const points = new Map([...mounted.routes.flat(), ...mounted.anchors].map(p => [p.id, p] as const))
  const at = (key: string) => {
    const point = points.get('xy-atlas-terminus-' + key)
    if (point?.y === undefined) throw new Error('Missing Terminus landing: ' + key)
    return { ...point, y: point.y }
  }
  const site = (key: string, zh: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-terminus-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const east = at('east')
  const district: WorldScenarioArea = {
    id: 'xy-terminus-story-close', name: t('归程坪', 'Westward Courtyard'),
    shape: { kind: 'box', minX: east.x - 82, maxX: east.x, minZ: east.z - 38, maxZ: east.z + 38 },
  }
  const entrance = site('entrance', '归坪路口', 'Courtyard entrance')
  const bridge = site('rain', '听雨桥', 'Rain bridge')
  const fork = site('cross', '庭前岔路', 'Court fork')
  const stele = site('stele', '题名坪', 'Stele court')
  const overlook = site('overlook', '望霞台', 'Horizon terrace')
  const hallBend = site('hall-bend', '北折廊', 'Hall approach')
  const hall = site('hall', '歇风阁', 'Shade hall')
  const guards: WorldScenarioCondition[] = [
    hasClue(E.tang, 'xy-clue-true-fan'),
    passedAtLeast('xy-main-journey', 'xy-m12-hide-fire', 1),
    { type: 'visibility', visible: false, target: { kind: 'structure', id: 'struct-fire-wall' } },
  ]
  const visit = (area: WorldScenarioArea) => {
    const ready: WorldScenarioConditionGroup = { mode: 'all', conditions: [
      ...guards, { type: 'in-area', entityId: E.wukong, areaId: area.id },
    ] }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'all', conditions: guards },
      readyWhen: ready, cancelWhen: { ...ready, negate: true },
    })
  }

  const g = scenarioGraph()
  const walk = (key: string, zh: string, en: string, place: WorldScenarioArea) =>
    g.wait('terminus-' + key, { walk: { label: t(zh, en), value: visit(place) } })
  const did = (id: string) => g.port(id, 'walk')
  const journal = (key: string, title: [string, string], body: [string, string]) =>
    g.act('terminus-log-' + key, { type: 'add-story', title: t(...title), body: t(...body), characterIds: [E.wukong] })
  const arm = g.wait('terminus-arm', {
    arrive: { ...afterSeconds(0), readyWhen: { mode: 'all', conditions: [
      ...guards, { type: 'in-area', entityId: E.wukong, areaId: district.id },
    ] } },
  })
  const begin = walk('begin', '尾声 · 到归坪路口', 'Epilogue · Enter the west courtyard', entrance)
  const span = walk('bridge', '走上听雨桥', 'Step onto Rain Bridge', bridge)
  const meet = walk('fork', '过桥，到庭前岔路', 'Cross to the court fork', fork)
  const choice = g.wait('terminus-choice', {
    directions: { label: t('上题名坪，为后来人留路线', 'Leave directions at the stele court'), value: visit(stele) },
    shelter: { label: t('走北折廊，给行路人留一席', 'Take the north walk and leave a place for travellers'), value: visit(hallBend) },
  }, { title: t('西行到此，留些什么？', 'What will you leave at the end of the road?') })
  g.chain(g.start('terminus-start'), arm)
  g.chain(g.port(arm, 'arrive'), begin)
  g.chain(did(begin), span)
  g.chain(did(span), meet)
  g.chain(did(meet), journal('choice', ['归程坪 · 石边两行字', 'Westward Courtyard · Two lines by the bridge'], [
    '听雨桥上还能听见水滴。石边两行旧字：“会认路的，留一句实话；愿留人的，给身后的人腾一席。”悟空停了脚，回头望了一眼来路。',
    'Water still ticks beneath the bridge. Two worn lines offer a choice: “If you know the road, leave one true direction. If you want company, make room for whoever comes next.” Wukong stops and looks back.',
  ]), choice)

  const known = g.check('terminus-read-road-notes', {
    stars: [hasClue(E.wukong, 'xy-clue-sunset-stars')],
    weather: [hasClue(E.wukong, 'xy-clue-sunset-weather')],
    high: [hasClue(E.wukong, 'xy-clue-high-pass-wind')],
    low: [hasClue(E.wukong, 'xy-clue-high-pass-water')],
    weights: [hasClue(E.wukong, 'xy-clue-stone-weights')],
  })
  const watch = walk('sky', '把路信留好，上望霞台', 'Leave the note and climb to the horizon', overlook)
  g.chain(g.port(choice, 'directions'), known)
  const notes: ReadonlyArray<readonly [string, string, string]> = [
    ['stars', '路信添了一行：三颗星同山鞍成线时，落霞峡的西路在山鞍下。', 'The note records the three stars Wukong sighted: at Sunset Gorge, the west road runs below the saddle they line up with.'],
    ['weather', '路信添了一行：落霞峡清早贴溪的石头尚湿，走内侧，别只看哪条更短。', 'The note records what Wukong learned at the shelter: early in the morning, take the inner path past Sunset Gorge. The stones along the stream stay wet.'],
    ['high', '路信写明：悟空走的是高岭垭口，风缓可过；低路他没有查。', 'The note says exactly which route Wukong checked: the wind had eased at the High Pass saddle. He did not inspect the low road.'],
    ['low', '路信写明：高岭峡桥下水已退，三道桥孔仍通；高路他没有查。', 'The note says that the High Pass gorge bridge was clear, with water flowing through all three openings. Wukong did not inspect the high road.'],
    ['weights', '悟空把石桥市车板的教训留下：交粮要分开记净重、筐重。长路上的误会，也常从漏掉的一笔起。', 'Wukong records what the Stone Bridge cart board taught him: write down the net grain and the basket weight separately. A missing line can become a long misunderstanding.'],
    ['else', '只写眼前这一段：出了白云铺，过听雨桥再上题名坪。没亲眼看过的岔路，就先不落笔。', 'He writes only what he has seen: beyond White Cloud Post, cross Rain Bridge to the stele court. He leaves the unfamiliar turns unmarked.'],
  ]
  for (const [port, cn, en] of notes) g.chain(g.port(known, port),
    journal(port, ['归程坪 · 路信落款', 'Westward Courtyard · A signed direction'], [cn, en]), watch)
  g.chain(did(watch), journal('overlook', ['望霞台 · 后来的人还在路上', 'Horizon terrace · Someone else is still on the road'], [
    '望霞台的两盏灯没有照远，只照亮最后一级石阶。够用了。悟空把手从栏边收回来，听见风里还有人走路的声音。',
    'The two lamps on the terrace do not reach the horizon. They light the last step, and that is enough. Wukong lifts his hand from the railing. Far back down the road, he can still hear footsteps.',
  ]), g.outcome('terminus-directions-done', 'xy-terminus-directions-left', { lock: true }))

  const settle = walk('hall', '循廊到歇风阁', 'Follow the covered walk to the shade hall', hall)
  g.chain(g.port(choice, 'shelter'), settle)
  const ending = g.check('terminus-remember-ending', {
    redeemed: [{ type: 'scenario-outcome', scenarioId: 'xy-main-journey', outcomeId: 'xy-ending-root-extinguished' }],
  })
  g.chain(did(settle), ending)
  g.chain(g.port(ending, 'redeemed'), journal('mercy', ['歇风阁 · 留一张空凳', 'Shade hall · An empty bench'], [
    '火根断了，旧怨也能放下。悟空没在驿簿上加一个名字，只把靠门的空凳擦干净，朝里挪半尺，免得下一位旅人淋雨。',
    'The fire is out at its root. There is room to set an old grievance down, too. Wukong writes no name in the register; he wipes the bench by the door and draws it farther into the shelter.',
  ]), 'terminus-seat-done')
  g.chain(g.port(ending, 'else'), journal('companions', ['歇风阁 · 留一张空凳', 'Shade hall · An empty bench'], [
    '一路上，有人等他回来，也有人替他照看行李。悟空把地上的湿包往里挪了挪。后来的人不用问，门边那张干凳是空着的。',
    'Some waited for him to return. Others watched his things while he was away. Wukong moves a damp bag off the floor. The next traveller need not ask: the dry bench by the door is free.',
  ]), 'terminus-seat-done')
  g.outcome('terminus-seat-done', 'xy-terminus-shelter-left', { lock: true })

  return {
    id: 'xy-side-terminus', assetId: LONG_ROAD_ID, enabled: true, priority: 17,
    title: t('归程坪 · 为后来人', 'Westward Courtyard · For those who follow'),
    description: t('走完全程后，沿听雨桥入庭。把核过的路线留下，或者去歇风阁为下一位旅人腾个座儿。',
      'Cross Rain Bridge at the end of the long road. Leave directions you can vouch for, or make room in the shade hall for the next traveller.'),
    castEntityIds: [E.wukong], areas: [district, entrance, bridge, fork, stele, overlook, hallBend, hall],
    graph: g.build(), processedEventIds: [],
  }
}
