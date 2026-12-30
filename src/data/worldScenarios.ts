import { compactActionChains, layoutScenarioGraph, moveGraphNodes } from '../lib/worldScenarioGraphAuthoring'
import { crossAnchorsForLine, extractCrossScenarioLinks } from '../lib/worldScenarioCanvasLayout'
import { LEGACY_JOURNEY_WEST_ID } from './worldScenarioIds'
import { extendMoyunVault } from './journeyWestMoyunVault'
import { installTemplePrecinct } from './journeyWestTemplePrecinct'
import { buildBlackrockOutpost, buildGrayRavenGallery, buildGrayRavenTavern, buildGrayRavenYard, buildOldQuarryDoor } from './grayRavenArchitecture'
import { createSingleBrickSteps, makeBrick } from '../lib/planUtils'
import { createEmptyWorldState, createWorldEntity } from '../lib/worldEntity'
import type { Locale } from '../types/locale'
import type { WorldEntityCommand, WorldRelationship, WorldScenarioAction, WorldState } from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import { createArthurScenario } from './worldScenarioArthur'
import { createHarryPotterScenario } from './worldScenarioHarryPotter'
import { createJourneyWestLongRoadScenario, LONG_ROAD_ID } from './journeyWestLongRoad'
import { expandLongRoadCore } from './journeyWestCoreReconstruction'
import { deepenLongRoadMountains } from './journeyWestLongRoadMountainScale'
import { routeCaptiveRescue, spaceLongRoadCore } from './journeyWestCoreSpacing'
import { mountTravelIntervals, placedTravelDistrict, travelApproach } from './journeyWestTravelLayout'
import { mountMeruAscent } from './journeyWestMeruAscent'
import { mountBlackPineGlade } from './journeyWestBlackPine'
import { buildJourneyWestCanalStory } from './journeyWestCanalStory'
import { buildCanalDistrict } from './journeyWestCanalDistrict'
import { buildScriptorium } from './journeyWestScriptorium'
import { buildJourneyWestScriptoriumStory } from './journeyWestScriptoriumStory'
import { buildCourierGarden } from './journeyWestCourierGarden'
import { buildJourneyWestCourierGardenStory } from './journeyWestCourierGardenStory'
import { buildCloudPost } from './journeyWestCloudPost'
import { buildTerminus } from './journeyWestTerminus'
import { buildJourneyWestTerminusStory } from './journeyWestTerminusStory'
import { buildLanternForest } from './journeyWestLanternForest'
import { buildReedFerry } from './journeyWestReedFerry'
import { buildJourneyWestTrailGuideAreas } from './journeyWestTrailGuide'
import { buildJourneyWestReedFerryStory } from './journeyWestReedFerryStory'
import { buildSunsetGorge } from './journeyWestSunsetGorge'
import { buildJourneyWestSunsetGorgeStory } from './journeyWestSunsetGorgeStory'
import { buildPilgrimageWetland } from './journeyWestPilgrimageWetland'
import { buildJourneyWestWetlandStory } from './journeyWestWetlandStory'
import { buildHighPass } from './journeyWestHighPass'
import { buildJourneyWestHighPassStory } from './journeyWestHighPassStory'
import { expandEasternDistrict } from './journeyWestEasternExpansion'
import { expandWesternDistrict } from './journeyWestWesternExpansion'
import { buildStoneMarket } from './journeyWestStoneMarket'
import { buildJourneyWestStoneMarketStory } from './journeyWestStoneMarketStory'
import { buildJourneyWestMarketStory } from './journeyWestMarketStory'
import { buildJourneyWestRefugeStory } from './journeyWestRefugeStory'
import { buildPilgrimMarket } from './journeyWestPilgrimMarket'
import { buildJourneyWestRefuge } from './journeyWestRefuge'
import { createOdysseyScenario } from './worldScenarioOdyssey'
import { afterSeconds, enters, scenarioGraph, talkTo } from '../lib/worldScenarioGraphBuilder'

const relationship = (targetEntityId: string, affinity: number): WorldRelationship => ({
  targetEntityId,
  affinity,
  trust: Math.max(0, affinity),
  hostility: Math.max(0, -affinity),
  fear: 0,
  repeatedInteractionCount: 0,
  encounters: 1,
  lastEventType: 'interaction',
  updatedAtSeconds: 0,
})

const createBorderTavernScenario = (locale: Locale): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const prompt = zh ? '一座有角色和开场剧情的边境酒馆' : 'a frontier tavern with characters and an opening story'
  const tavern = buildGrayRavenTavern()
  const courtyard = buildGrayRavenYard()
  const gallery = buildGrayRavenGallery()
  const quarryEntrance = buildOldQuarryDoor()
  const blackrockOutpost = buildBlackrockOutpost()
  const tavernStructureId = 'scenario-border-tavern-structure'
  const courtyardStructureId = 'scenario-border-tavern-courtyard'
  const quarryEntranceStructureId = 'scenario-border-tavern-quarry-entrance'
  const blackrockOutpostStructureId = 'scenario-border-tavern-blackrock-outpost'
  const raidApproachAreaId = 'scenario-border-tavern-raid-approach'
  const guestbookAreaId = 'scenario-border-tavern-guestbook-desk'
  const defendStageId = 'scenario-border-tavern-defend'
  const path = [
    makeBrick('tile-1x2', 'tan', 14, 0, 2),
    makeBrick('tile-1x2', 'tan', 15, 0, 3),
    makeBrick('tile-1x2', 'gray', 16, 0, 4),
  ]
  const bricks = [...tavern.bricks, ...courtyard.bricks, ...path, ...quarryEntrance.bricks, ...blackrockOutpost.bricks, ...gallery.bricks]
  const plan = {
    source: 'template-local' as const,
    id: 'scenario-border-tavern-plan',
    title: zh ? '灰鸦边境酒馆' : 'Gray Raven Frontier Tavern',
    prompt,
    bricks,
    steps: createSingleBrickSteps(bricks),
    structures: [
      {
        id: tavernStructureId,
        name: zh ? '灰鸦酒馆' : 'Gray Raven Tavern',
        description: zh ? '旅人交换消息、佣兵等待委托的边境酒馆。' : 'A frontier inn where travelers trade news and mercenaries wait for work.',
        brickIds: tavern.bricks.map((brick) => brick.id),
        roofBrickIds: tavern.roofBrickIds,
      },
      {
        id: courtyardStructureId,
        name: zh ? '酒馆马厩与庭院' : 'Tavern Stable and Yard',
        description: zh ? '酒馆东侧的马厩、长桌与路灯，是角色集结和交谈的开放区域。' : 'The stable, long table, and lantern yard east of the tavern where characters gather.',
        brickIds: courtyard.bricks.map((brick) => brick.id),
        roofBrickIds: courtyard.roofBrickIds,
      },
      {
        id: quarryEntranceStructureId,
        name: zh ? '旧采石场密门' : 'Old Quarry Hidden Door',
        description: zh ? '被碎石伪装的地下入口；调查断箭后才会显露，通往扣押商队的旧采石场。' : 'A rubble-disguised underground entrance revealed by investigating the broken arrow.',
        brickIds: quarryEntrance.bricks.map((brick) => brick.id),
        roofBrickIds: quarryEntrance.roofBrickIds,
      },
      {
        id: blackrockOutpostStructureId,
        name: zh ? '黑岩废弃前哨' : 'Abandoned Blackrock Outpost',
        description: zh ? '藏在酒馆后方林线、实际仍存放补给和军用箭矢的隐蔽前哨，在使者暴露身份后出现。' : 'A concealed outpost behind the tavern tree line, still holding supplies and military arrows until the envoy is exposed.',
        brickIds: blackrockOutpost.bricks.map((brick) => brick.id),
      },
      {
        id: 'scenario-border-tavern-ledger-gallery',
        name: zh ? '玛拉的账房廊' : 'Mara’s Ledger Gallery',
        description: zh ? '从酒馆吧台向西，穿过账桌旁的双拱廊，便能绕回门前的商路。' : 'A writing table west of the bar, with twin arches leading back to the caravan road.',
        brickIds: gallery.bricks.map(brick => brick.id),
        roofBrickIds: gallery.roofBrickIds,
      },
    ],
  }

  const innkeeper = createWorldEntityDefinition('priest', {
    id: 'scenario-innkeeper',
    name: zh ? '玛拉' : 'Mara',
    description: zh ? '灰鸦酒馆的老板兼治疗者，知道每一条经过边境的传闻。' : 'The tavern keeper and healer who hears every rumor crossing the frontier.',
    factionId: 'blue',
    transform: { x: 2, z: -3, rotationRadians: 0 },
  })
  const knight = createWorldEntityDefinition('knight', {
    id: 'scenario-guard',
    name: zh ? '罗兰' : 'Roland',
    description: zh ? '受雇守护酒馆的骑士，正在调查失踪的商队。' : 'A hired knight investigating a missing caravan.',
    factionId: 'blue',
    controller: 'player',
    transform: { x: 6, z: -3, rotationRadians: 0 },
  })
  const archer = createWorldEntityDefinition('archer', {
    id: 'scenario-scout',
    name: zh ? '艾琳' : 'Eileen',
    description: zh ? '刚从北方山路归来的斥候，带回了不祥的线索。' : 'A scout newly returned from the northern road with an ominous clue.',
    factionId: 'neutral',
    transform: { x: 10, z: -3, rotationRadians: 0 },
  })
  const stranger = createWorldEntityDefinition('knight', {
    id: 'scenario-stranger',
    name: zh ? '黑岩使者' : 'Blackrock Envoy',
    description: zh ? '在酒馆外徘徊的陌生武士，似乎不希望调查继续。' : 'A stranger lingering beyond the tavern who seems eager to end the investigation.',
    factionId: 'neutral',
    transform: { x: 19, z: -3, rotationRadians: Math.PI },
  })
  const sentry = createWorldEntityDefinition('pikeman', {
    id: 'scenario-blackrock-sentry',
    name: zh ? '黑岩哨兵' : 'Blackrock Sentry',
    description: zh ? '潜伏在黑岩废弃前哨外的长枪哨兵，听候使者信号随时支援。' : 'A Blackrock pikeman stationed at the concealed outpost, waiting for the envoy’s signal.',
    factionId: 'neutral',
    transform: { x: 13, z: 10, rotationRadians: -Math.PI / 2 },
  })
  const survivor = createWorldEntityDefinition('pikeman', {
    id: 'scenario-caravan-survivor',
    name: zh ? '加雷斯' : 'Gareth',
    description: zh ? '被扣在旧采石场密门后的商队护卫，掌握着黑岩补给线的去向。' : 'A caravan guard held behind the old quarry door who knows where Blackrock moved the cargo.',
    factionId: 'neutral',
    transform: { x: 20, z: 11, rotationRadians: Math.PI },
  })
  // Stay at the outpost while the player chooses a tactic. Idle social
  // commands can otherwise lead the sentry into the narrow yard entrance.
  sentry.autonomy.holdPositionWhenIdle = true
  survivor.autonomy.holdPositionWhenIdle = true
  const startFight: WorldScenarioAction[] = [
    { type: 'set-faction', entityId: stranger.id, factionId: 'red' },
    { type: 'issue-command', entityId: stranger.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
    { type: 'set-faction', entityId: sentry.id, factionId: 'red' },
    { type: 'issue-command', entityId: sentry.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
  ]
  const startEnvoyOnlyFight: WorldScenarioAction[] = [
    { type: 'set-faction', entityId: stranger.id, factionId: 'red' },
    { type: 'issue-command', entityId: stranger.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
  ]
  stranger.health = 180
  stranger.maxHealth = 180
  sentry.health = 115
  sentry.maxHealth = 115
  survivor.health = 110
  survivor.maxHealth = 110
  innkeeper.mind.spark = {
    motive: zh ? '守住灰鸦酒馆，也守住每个投宿者活着离开的机会' : 'Keep the Gray Raven safe and give every guest a chance to leave alive.',
    temperament: zh ? '沉着、善于观察、不会轻易泄露客人的隐私' : 'Calm, observant, and discreet with guests.',
    voice: zh ? '温和但不含糊，常用酒馆里的细节提醒别人' : 'Warm but precise, often pointing to small details from the tavern.',
    initiative: 0.58,
  }
  knight.mind.spark = {
    motive: zh ? '找到失踪商队，并保护灰鸦酒馆不被牵连' : 'Find the missing caravan without sacrificing the Gray Raven.',
    temperament: zh ? '正直、坚决、愿意先求证再拔剑' : 'Honorable and determined, seeking proof before drawing steel.',
    voice: zh ? '直接而克制，提问时会说出证据' : 'Direct and restrained, naming evidence when asking questions.',
    initiative: 0.76,
  }
  archer.mind.spark = {
    motive: zh ? '查明北路异常，让可靠的线索落到能行动的人手中' : 'Explain the northern-road disturbance and put reliable clues in capable hands.',
    temperament: zh ? '敏锐、谨慎，信任需要通过共同承担风险来建立' : 'Perceptive and cautious; trust grows through shared risk.',
    voice: zh ? '用观察到的痕迹说话，不夸大没有证实的结论' : 'Speaks through observed traces without overstating conclusions.',
    initiative: 0.64,
  }
  stranger.mind.spark = {
    motive: zh ? '掩盖旧采石场的用途，拖延调查直到同伴撤走' : 'Hide the quarry operation and delay the investigation until his allies withdraw.',
    temperament: zh ? '多疑、冷硬，被证据逼到角落时会转为威胁' : 'Suspicious and severe, turning threatening when cornered by proof.',
    voice: zh ? '短促、讥讽，尽量反问而不主动透露事实' : 'Curt and sardonic, deflecting with questions instead of volunteering facts.',
    initiative: 0.46,
  }
  sentry.mind.spark = {
    motive: zh ? '守住林线里的黑岩前哨，一旦信号亮起就夹击闯入者' : 'Guard the Blackrock outpost in the tree line and flank intruders on signal.',
    temperament: zh ? '纪律严明、警惕，习惯听从使者号令' : 'Disciplined, alert, and loyal to the envoy’s orders.',
    voice: zh ? '简短、生硬，像军营里的口令' : 'Clipped and rigid, like garrison watch calls.',
    initiative: 0.52,
  }
  survivor.mind.spark = {
    motive: zh ? '把商队幸存者的下落和黑岩账簿交给可靠的人' : 'Deliver the caravan survivors’ trail and Blackrock ledger to someone trustworthy.',
    temperament: zh ? '疲惫但坚韧，对同伴重情重义' : 'Weary yet resilient, fiercely loyal to his fellow guards.',
    voice: zh ? '沙哑而诚恳，记住每个地名与标记' : 'Hoarse and earnest, remembering every landmark and mark.',
    initiative: 0.62,
  }
  innkeeper.commandQueue = [{ type: 'wander', seed: 31 }]
  archer.commandQueue = [{ type: 'follow', target: { kind: 'entity', id: knight.id } }]
  stranger.commandQueue = [{ type: 'wander', seed: 73 }]
  sentry.commandQueue = [{ type: 'guard', target: { kind: 'structure', id: blackrockOutpostStructureId } }]
  survivor.commandQueue = [{ type: 'stop' }]

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 42731,
    entities: [innkeeper, knight, archer, stranger, sentry, survivor],
    hiddenTargets: [
      { kind: 'structure', id: quarryEntranceStructureId },
      { kind: 'structure', id: blackrockOutpostStructureId },
      { kind: 'entity', id: sentry.id },
      { kind: 'entity', id: survivor.id },
    ],
    narrative: {
      processedEventIds: [],
      memoriesByEntityId: {},
      cluesByEntityId: {
        [innkeeper.id]: [{
          id: 'gray-raven-envoy-reaction',
          holderId: innkeeper.id,
          text: zh ? '黑岩使者听见“断箭”后便不再碰酒杯，并一直观察北门。' : 'The envoy stopped touching his drink after hearing “broken arrow” and kept watching the north door.',
          kind: 'rumor',
          confidence: 0.82,
          tags: zh ? ['黑岩使者', '断箭', '酒杯'] : ['envoy', 'broken arrow', 'drink'],
          learnedAtSeconds: 0,
        }],
        [archer.id]: [{
          id: 'gray-raven-broken-arrow',
          holderId: archer.id,
          text: zh ? '断箭带有黑岩军用切口和旧采石场独有的灰白石粉；使者靴边也有同样石粉。' : 'The arrow has a Blackrock military cut and pale old-quarry dust; the envoy carries the same dust on his boots.',
          kind: 'fact',
          confidence: 0.96,
          tags: zh ? ['断箭', '黑岩纹章', '旧采石场', '石粉', '黑岩使者'] : ['broken arrow', 'Blackrock', 'old quarry', 'dust', 'envoy'],
          learnedAtSeconds: 0,
        }],
        [stranger.id]: [{
          id: 'gray-raven-caravan-location',
          holderId: stranger.id,
          text: zh ? '失踪商队被扣在旧采石场，作为引诱北境巡逻队的诱饵。' : 'The missing caravan is held in the old quarry as bait for the northern patrol.',
          kind: 'secret',
          confidence: 1,
          tags: zh ? ['失踪商队', '旧采石场', '巡逻队', '诱饵'] : ['missing caravan', 'old quarry', 'patrol', 'bait'],
          learnedAtSeconds: 0,
        }],
      },
      directorTurns: [],
      relationshipsByEntityId: {
        [innkeeper.id]: {
          [knight.id]: relationship(knight.id, 28),
          [archer.id]: relationship(archer.id, 22),
        },
        [knight.id]: {
          [innkeeper.id]: relationship(innkeeper.id, 28),
          [archer.id]: relationship(archer.id, 35),
          [stranger.id]: relationship(stranger.id, -45),
        },
        [archer.id]: {
          [knight.id]: relationship(knight.id, 35),
          [stranger.id]: relationship(stranger.id, -30),
        },
        [stranger.id]: {
          [knight.id]: relationship(knight.id, -45),
          [archer.id]: relationship(archer.id, -30),
        },
      },
      stories: [{
        id: 'scenario-border-tavern-opening',
        title: zh ? '第 1 章 · 没有归来的商队' : 'Chapter 1 · The Caravan That Never Returned',
        body: zh
          ? '北方商队已经迟到三天。艾琳带回一枚刻着黑岩纹章的断箭，罗兰决定天亮后沿旧路追查。玛拉却注意到，酒馆外那位陌生人从听见“断箭”二字起，就再也没有碰过杯中的酒。'
          : 'The northern caravan is three days late. Eileen returned with a broken arrow bearing the Blackrock crest, and Roland plans to search the old road at dawn. Mara noticed that the stranger outside has not touched his drink since hearing the words “broken arrow.”',
        createdAtSeconds: 0,
        eventIds: [],
        characterIds: [innkeeper.id, knight.id, archer.id, stranger.id],
        chapterNumber: 1,
        source: 'local',
      }],
    },
  }

  // Storylines as node graphs (docs/world_scenario_node_graph_design_zh.md ch. 15). Node ids keep
  // the former stage ids, so "node progress" conditions and old references stay readable.
  const grayRavenMainGraph = () => {
    const g = scenarioGraph()
    const investigate = g.wait('scenario-border-tavern-investigate', { talk: talkTo(knight.id, archer.id) }, {
      title: zh ? '询问北路斥候' : 'Question the Northern Scout',
      description: zh
        ? '让罗兰与艾琳交谈。对话结束后，断箭指向的旧采石场密门会显现。'
        : 'Have Roland talk with Eileen. When the dialogue ends, the hidden quarry door indicated by the arrow will be revealed.',
    })
    const searchQuarry = g.wait('scenario-border-tavern-search-quarry', {
      arrive: { eventType: 'command-complete', commandType: 'move', actorId: knight.id, targetId: quarryEntranceStructureId },
    }, {
      title: zh ? '前往采石场查证' : 'Search the quarry entrance',
      description: zh ? '沿庭院外的小路去密门，查看商队留下的痕迹。' : 'Take the path beyond the yard and look for traces of the caravan.',
    })
    const confront = g.wait('scenario-border-tavern-confront', { talk: talkTo(knight.id, stranger.id) }, {
      title: zh ? '对质黑岩使者' : 'Confront the Blackrock Envoy',
      description: zh
        ? '拿商队货封与使者对质，查清前哨的位置。'
        : 'Confront the envoy with the caravan seal and uncover the outpost.',
    })
    // Checked in order: the two moves first, then the attack (as the old branches were).
    const standOff = g.wait('scenario-border-tavern-stand-off', {
      'fall-back': { label: zh ? '退到庭院' : 'Fall back to the yard', value: { eventType: 'command-complete', commandType: 'move', actorId: knight.id, targetId: courtyardStructureId } },
      raid: { label: zh ? '奇袭黑岩前哨' : 'Rush the Blackrock outpost', value: { eventType: 'area-enter', actorId: knight.id, targetId: raidApproachAreaId } },
      fight: { label: zh ? '原地迎战' : 'Fight here', value: { eventType: 'command-issued', commandType: 'attack', actorId: knight.id, targetId: stranger.id } },
    }, {
      title: zh ? '原地迎战' : 'Fight here',
      description: zh ? '直接迎战使者与哨兵，或先退到庭院拉开距离，也可抢先奇袭黑岩前哨切断增援。' : 'Attack directly, fall back to the yard for room, or rush the Blackrock outpost to cut off reinforcements.',
    })
    const defend = g.wait(defendStageId, {
      retreat: { label: zh ? '停战撤退' : 'Truce & Retreat', value: { eventType: 'defeated', targetId: knight.id } },
      win: { eventType: 'defeated', targetId: stranger.id },
    }, {
      title: zh ? '守住灰鸦酒馆' : 'Defend the Gray Raven Tavern',
      description: zh
        ? '击败黑岩使者。若此前邀请艾琳入队，她会以弓箭支援，玛拉则负责救治；胜利后采石场密门会有动静。'
        : 'Defeat the Blackrock Envoy. Eileen provides ranged support if recruited, and Mara heals. Victory opens the way to the quarry survivor.',
    })
    const rescue = g.wait('scenario-border-tavern-rescue', { talk: talkTo(knight.id, survivor.id) }, {
      title: zh ? '解救采石场幸存者' : 'Rescue the Quarry Survivor',
      description: zh
        ? '前往旧采石场密门与现身的商队护卫加雷斯交谈，了解黑岩堡垒的真相。'
        : 'Talk with Gareth outside the quarry door to learn what Blackrock did with the caravan.',
    })

    g.chain(g.start(), investigate)
    g.chain(
      g.port(investigate, 'talk'),
      g.say('investigate-say', [
        {
          id: 'investigate-roland', speakerId: knight.id, durationSeconds: 3.8,
          text: zh ? '艾琳，把你在北路找到的东西再说一遍。' : 'Eileen, tell me again what you found on the northern road.',
        },
        {
          id: 'investigate-eileen', speakerId: archer.id, durationSeconds: 5.2,
          text: zh ? '断箭上有黑岩纹章，还有旧采石场独有的灰白石粉。那个使者的靴边也沾着同样的粉末。' : 'The broken arrow bears the Blackrock crest and pale dust unique to the old quarry. The envoy has the same dust on his boots.',
        },
        {
          id: 'investigate-roland-answer', speakerId: knight.id, durationSeconds: 3.8,
          text: zh ? '先去密门看看。有证据在手，再回来问他。' : 'Let’s check the hidden entrance first. We can confront him once we have proof.',
        },
      ], { title: zh ? '询问北路斥候' : 'Question the Northern Scout' }),
      g.acts('investigate-act', [
        {
          type: 'grant-clue',
          entityId: knight.id,
          clue: {
            id: 'gray-raven-broken-arrow',
            text: zh ? '断箭带有黑岩军用切口和旧采石场独有的灰白石粉；使者靴边也有同样石粉。' : 'The arrow has a Blackrock military cut and pale old-quarry dust; the envoy carries the same dust on his boots.',
            kind: 'fact',
            confidence: 0.94,
            tags: zh ? ['断箭', '黑岩纹章', '旧采石场', '石粉', '黑岩使者'] : ['broken arrow', 'Blackrock', 'old quarry', 'dust', 'envoy'],
          },
        },
        {
          type: 'add-story',
          title: zh ? '第 2 章 · 断箭上的新伤' : 'Chapter 2 · Fresh Marks on the Broken Arrow',
          body: zh
            ? '艾琳把箭杆往手心一磕，一撮灰白石粉落在黑岩纹章旁。“酒馆东边只那座旧采石场有这种石头。”她指出乱石间藏门的位置。商队到底来没来过，还得罗兰亲自去看。'
            : 'Eileen taps the broken arrow against her palm. Pale dust falls from the Blackrock crest. Only the old quarry east of the inn cuts that stone. She points out where the door lies under the rubble; Roland still has to see whether the caravan passed that way.',
          characterIds: [knight.id, archer.id, stranger.id],
        },
        { type: 'set-visibility', target: { kind: 'structure', id: quarryEntranceStructureId }, visible: true },
      ]),
      searchQuarry,
    )
    g.chain(g.port(searchQuarry, 'arrive'), g.acts('search-quarry-act', [
        {
          type: 'grant-clue',
          entityId: knight.id,
          clue: {
            id: 'gray-raven-cargo-seal',
            text: zh ? '密门外找到商队的破损货封。货封缠着与使者腰间相同的黑岩封绳。' : 'A broken caravan seal at the hidden entrance is tied with the same Blackrock cord the envoy wears.',
            kind: 'fact',
            confidence: 1,
            tags: zh ? ['货封', '旧采石场', '黑岩使者'] : ['cargo seal', 'quarry', 'envoy'],
          },
        },
        {
          type: 'add-story',
          title: zh ? '证据 · 商队货封' : 'Evidence · The caravan seal',
          body: zh ? '罗兰在密门外捡到一枚断裂的商队货封。系货封的黑岩封绳，和使者腰间露出的那截一模一样。' : 'Roland finds a broken caravan seal outside the hidden entrance. The Blackrock cord matches the one hanging from the envoy’s belt.',
          characterIds: [knight.id],
        },
      ]), confront)
    g.chain(
      g.port(confront, 'talk'),
      g.say('confront-say', [
        {
          id: 'confront-roland', speakerId: knight.id, durationSeconds: 5,
          text: zh ? '这枚货封是在密门外找到的，上面缠着你们的封绳。商队在哪儿？' : 'This seal was outside the hidden door. It’s tied with your cord. Where is the caravan?',
        },
        {
          id: 'confront-envoy-denial', speakerId: stranger.id, durationSeconds: 4.5,
          text: zh ? '一枚货封能说明什么？也许是他们自己扔下的。' : 'What does one seal prove? Maybe they dropped it themselves.',
        },
        {
          id: 'confront-eileen', speakerId: archer.id, durationSeconds: 5.2,
          text: zh ? '箭尾的切口是黑岩军用制式。你骗不了我们。' : 'The cut on the shaft is Blackrock military issue. You cannot deceive us.',
        },
        {
          id: 'confront-envoy-threat', speakerId: stranger.id, durationSeconds: 5,
          text: zh ? '不错，商队只是诱饵。等北境巡逻队进了采石场，没有一个能出去。你也一样。' : 'The caravan was bait. Once the northern patrol walks into the quarry, not one of them walks out. Neither do you.',
        },
      ], { title: zh ? '对质黑岩使者' : 'Confront the Blackrock Envoy' }),
      g.acts('confront-act', [
        {
          type: 'add-story',
          title: zh ? '第 3 章 · 酒杯落地' : 'Chapter 3 · The Fallen Cup',
          body: zh
            ? '黑岩使者摔碎酒杯，拔剑承认商队被扣作诱饵。黑岩前哨的补给箱上亮起一盆红火，一名黑岩哨兵持枪现身。玛拉指向庭院，而艾琳低声提醒：也可以抢先奇袭前哨。'
            : 'The envoy shatters his cup, draws steel, and admits the caravan was taken as bait. A red signal fire flares on the outpost supply crates and a Blackrock sentry steps out. Mara points to the open yard, while Eileen whispers they could rush the outpost first.',
          characterIds: [innkeeper.id, knight.id, archer.id, stranger.id, sentry.id],
        },
        { type: 'set-visibility', target: { kind: 'structure', id: blackrockOutpostStructureId }, visible: true },
        { type: 'set-visibility', target: { kind: 'entity', id: sentry.id }, visible: true },
      ]),
      standOff,
    )
    // As before, the chosen tactic is recorded as the storyline outcome until the story ends.
    g.chain(g.port(standOff, 'fall-back'), g.outcome('fall-back-chosen', 'gray-raven-fall-back', { lock: false, endStoryline: false }), g.acts('fall-back-act', [
        {
          type: 'add-story',
          title: zh ? '庭院 · 拉开距离' : 'The yard · Room to move',
          body: zh ? '罗兰退到庭院，黑岩使者与哨兵分路追来。桌边的空地让双方拉开了距离。' : 'Roland falls back to the yard as the envoy and sentry give chase. The open ground gives room to maneuver.',
          characterIds: [knight.id, stranger.id, sentry.id],
        },
        ...startFight,
      ]), defend)
    g.chain(
      g.port(standOff, 'raid'),
      g.acts('raid-snuff-signal', blackrockOutpost.flameBrickIds.map(id => ({
        type: 'set-visibility', target: { kind: 'brick', id }, visible: false,
      }))),
      g.say('raid-say', [
        {
          id: 'raid-outpost-roland',
          speakerId: knight.id,
          durationSeconds: 3.6,
          text: zh ? '信号火灭了！你的增援不会再过来了。' : 'The signal fire is out. No reinforcements for you.',
        },
        {
          id: 'raid-outpost-sentry',
          speakerId: sentry.id,
          durationSeconds: 3.4,
          text: zh ? '火灭了！我绕到塔后去报信！' : 'The fire is out! I’ll take the track behind the tower!',
        },
      ], { title: zh ? '奇袭黑岩前哨' : 'Rush the Blackrock outpost' }),
      g.acts('raid-act', [
        { type: 'set-faction', entityId: sentry.id, factionId: 'neutral' },
        // Exit along the track behind the tower, rather than wandering and
        // blinking out on a fixed timer. The envoy fight proceeds independently.
        { type: 'issue-command', entityId: sentry.id, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:5,0,19' } } },
        {
          type: 'add-story',
          title: zh ? '林线 · 切断增援' : 'Tree line · Cutting off support',
          body: zh ? '罗兰抢进补给间，扑灭了箱上的信号火。哨兵转身奔向瞭望塔后的小路，留下使者独自拔剑。' : 'Roland smothers the signal fire on the supply crates. The sentry breaks for the track behind the watchtower, leaving the envoy to draw steel alone.',
          characterIds: [knight.id, stranger.id, sentry.id],
        },
        ...startEnvoyOnlyFight,
      ]),
      g.outcome('raid-chosen', 'gray-raven-raid-outpost', { lock: false, endStoryline: false }),
      defend,
    )
    g.chain(g.port(standOff, 'fight'), g.acts('fight-act', startFight), defend)
    g.chain(
      g.port(defend, 'retreat'),
      g.acts('retreat-act', [
        { type: 'set-faction', entityId: stranger.id, factionId: 'neutral' },
        { type: 'issue-command', entityId: stranger.id, command: { type: 'wander' } },
        { type: 'set-faction', entityId: sentry.id, factionId: 'neutral' },
        { type: 'issue-command', entityId: sentry.id, command: { type: 'wander' } },
        {
          type: 'add-story',
          title: zh ? '败局 · 灰鸦暂熄' : 'Defeat · The Gray Raven Dims',
          body: zh
            ? '罗兰倒下后，玛拉举起白布换来短暂停战。黑岩使者带着哨兵撤入林线，酒馆保住了性命，却失去了追查商队的最佳时机。'
            : 'When Roland falls, Mara raises a white cloth and wins a brief truce. The wounded envoy and sentry retreat; the tavern survives, but the best chance to find the caravan is lost.',
          characterIds: [knight.id, archer.id, stranger.id, sentry.id],
        },
        {
          type: 'set-visibility',
          target: { kind: 'entity', id: stranger.id },
          visible: false,
          delaySeconds: 2.5,
        },
        {
          type: 'set-visibility',
          target: { kind: 'entity', id: sentry.id },
          visible: false,
        },
      ]),
      g.outcome('gray-raven-retreat', 'gray-raven-retreat', { title: zh ? '停战撤退' : 'Truce & Retreat', lock: false }),
    )
    g.chain(
      g.port(defend, 'win'),
      g.acts('defend-open-quarry', quarryEntrance.hatchBrickIds.map(id => ({
        type: 'set-visibility', target: { kind: 'brick', id }, visible: false,
      }))),
      g.acts('defend-act', [
        { type: 'set-faction', entityId: sentry.id, factionId: 'neutral' },
        { type: 'issue-command', entityId: sentry.id, command: { type: 'wander' } },
        { type: 'set-visibility', target: { kind: 'entity', id: sentry.id }, visible: false },
        { type: 'set-visibility', target: { kind: 'entity', id: survivor.id }, visible: true },
        {
          type: 'add-story',
          title: zh ? '第 4 章 · 黎明前的灰鸦' : 'Chapter 4 · The Gray Raven Before Dawn',
          body: zh
            ? '使者倒下后，采石场终于安静下来。一声门栓响，一个浑身石粉的商队护卫正试着走出牢门。'
            : 'The envoy falls, and the quarry goes quiet. A bolt clatters: a dust-covered caravan guard is making his way out of the cell.',
          characterIds: [innkeeper.id, knight.id, archer.id, stranger.id, survivor.id],
        },
        {
          type: 'issue-command', entityId: survivor.id,
          command: { type: 'move', target: { kind: 'waypoint', id: 'point:20,0,7' } },
        },
      ]),
      rescue,
    )
    g.chain(
      g.port(rescue, 'talk'),
      g.say('rescue-say', [
        {
          id: 'rescue-gareth',
          speakerId: survivor.id,
          durationSeconds: 5,
          text: zh ? '总算等到外面安静下来了……我是商队护卫加雷斯。黑岩的人把货车拆走，留我在这里当诱饵。' : 'It finally went quiet out here… I’m Gareth of the caravan guard. Blackrock hauled the wagons north and left me as bait.',
        },
        {
          id: 'rescue-roland',
          speakerId: knight.id,
          durationSeconds: 4.4,
          text: zh ? '你安全了，先回酒馆让玛拉处理伤口。他们把商队其余人带去了哪里？' : 'You’re safe now—Mara can tend your wounds. Where did they take the rest of the caravan?',
        },
        {
          id: 'rescue-gareth-ledger',
          speakerId: survivor.id,
          durationSeconds: 5.2,
          text: zh ? '我偷偷抄下了他们的转运账页，全都指向北峡谷的黑岩堡垒。如果你们要追，算我一根长枪。' : 'I copied their transfer ledger—everything leads to Blackrock Keep in the north pass. If you’re going after them, my pike is yours.',
        },
      ], { title: zh ? '解救采石场幸存者' : 'Rescue the Quarry Survivor' }),
      g.acts('rescue-act', [
        {
          type: 'grant-clue',
          entityId: knight.id,
          clue: {
            id: 'gray-raven-blackrock-ledger',
            text: zh ? '加雷斯抄下的转运账页显示，商队幸存者与货物正被押往北峡谷的黑岩堡垒。' : 'Gareth’s copied transfer ledger shows the remaining caravan crew and cargo were moved to Blackrock Keep in the north pass.',
            kind: 'fact',
            confidence: 1,
            tags: zh ? ['转运账页', '黑岩堡垒', '北峡谷', '加雷斯'] : ['ledger', 'Blackrock Keep', 'north pass', 'Gareth'],
          },
        },
        { type: 'set-faction', entityId: survivor.id, factionId: 'blue' },
        {
          type: 'join-party',
          entityId: survivor.id,
          leaderId: knight.id,
          partyName: zh ? '灰鸦调查队' : 'Gray Raven Investigators',
        },
        {
          type: 'add-story',
          title: zh ? '第 5 章 · 黎明与残存的账簿' : 'Chapter 5 · Dawn and the Salvaged Ledger',
          body: zh
            ? '加雷斯脱险并加入灰鸦调查队。远处终于响起北境巡逻队的号角，酒馆保存下来的断箭、货封与转运账页，正式指明了下一站——黑岩堡垒。'
            : 'Gareth joins the Gray Raven Investigators as the northern patrol horn sounds at last. Together, the broken arrow, cargo seal, and salvaged ledger point cleanly toward the next chapter: Blackrock Keep.',
          characterIds: [innkeeper.id, knight.id, archer.id, survivor.id],
        },
      ]),
      g.outcome('gray-raven-completed', 'completed', { lock: false }),
    )
    return g.build()
  }

  const eileenCompanionGraph = () => {
    const g = scenarioGraph()
    const recruit = g.wait('scenario-border-tavern-recruit-eileen', {
      talk: talkTo(knight.id, archer.id, {
        conditions: {
          mode: 'all',
          conditions: [
            { type: 'clue', entityId: knight.id, clueId: 'gray-raven-broken-arrow' },
            { type: 'entity-alive', entityId: knight.id, alive: true },
            { type: 'entity-alive', entityId: archer.id, alive: true },
          ],
        },
      }),
    }, {
      title: zh ? '邀请艾琳同行' : 'Invite Eileen to Join',
      description: zh
        ? '一起查明断箭上的线索后，再邀请艾琳同行。'
        : 'Invite Eileen after investigating the broken arrow together.',
    })
    g.chain(g.start(), recruit)
    g.chain(
      g.port(recruit, 'talk'),
      g.say('recruit-eileen-say', [
        {
          id: 'recruit-eileen-roland',
          speakerId: knight.id,
          durationSeconds: 4.8,
          text: zh
            ? '北路不会太平。你愿意和我一起查下去吗？不是作为向导，是作为能把后背交给彼此的同伴。'
            : 'The northern road will not be quiet. Will you investigate it with me—not as a guide, but as a companion I can trust at my back?',
        },
        {
          id: 'recruit-eileen-reason',
          speakerId: archer.id,
          durationSeconds: 5.2,
          text: zh
            ? '失踪商队里有教我认路的人。我本来就没打算袖手旁观，只是不想把命交给一个还不信任的人。'
            : 'Someone in that caravan taught me these roads. I never meant to stand aside; I simply would not trust my life to a stranger.',
        },
        {
          id: 'recruit-eileen-promise',
          speakerId: knight.id,
          durationSeconds: 3.8,
          text: zh
            ? '那就一起把他们带回来。我走在前面，你替我看住身后。'
            : 'Then we bring them home together. I will take the front; you watch my back.',
        },
        {
          id: 'recruit-eileen-accept',
          speakerId: archer.id,
          durationSeconds: 3.6,
          text: zh ? '说定了。从现在起，我的箭和你走同一条路。' : 'Agreed. From now on, my arrows travel the same road as you.',
        },
      ], { title: zh ? '邀请艾琳同行' : 'Invite Eileen to Join' }),
      g.acts('recruit-eileen-act', [
        { type: 'set-faction', entityId: archer.id, factionId: 'blue' },
        {
          type: 'join-party',
          entityId: archer.id,
          leaderId: knight.id,
          partyName: zh ? '灰鸦调查队' : 'Gray Raven Investigators',
        },
        { type: 'issue-command', entityId: archer.id, command: { type: 'stop' } },
        {
          type: 'add-story',
          title: zh ? '同伴 · 北路的约定' : 'Companion · A Promise on the Northern Road',
          body: zh
            ? '共同核对断箭的线索后，艾琳确认罗兰愿意倾听，也不会把同伴当作棋子。她系紧箭囊，正式加入调查；若战斗爆发，她会从后方以弓箭掩护罗兰。'
            : 'After investigating the broken arrow together, Eileen sees that Roland listens and does not treat companions as pieces on a board. She tightens her quiver and joins the investigation, ready to cover Roland with her bow.',
          characterIds: [knight.id, archer.id],
        },
      ]),
    )
    return g.build()
  }

  const maraLedgerGraph = () => {
    const g = scenarioGraph()
    const ask = g.wait('scenario-border-tavern-ask-mara', {
      talk: talkTo(knight.id, innkeeper.id, {
        conditions: {
          mode: 'all',
          conditions: [
            { type: 'clue', entityId: knight.id, clueId: 'gray-raven-broken-arrow' },
            { type: 'entity-alive', entityId: knight.id, alive: true },
            { type: 'entity-alive', entityId: innkeeper.id, alive: true },
          ],
        },
      }),
    }, {
      title: zh ? '向玛拉打听使者来历' : 'Ask Mara About the Envoy',
      description: zh
        ? '获得断箭线索后与玛拉交谈，听听她这几天在柜台后的观察。'
        : 'Talk with Mara after getting the broken-arrow clue to hear what she noticed from behind the bar.',
    })
    const desk = g.wait('scenario-border-tavern-read-guestbook', {
      read: {
        label: zh ? '去西廊读账本' : 'Read the guestbook in the west gallery',
        value: enters(knight.id, guestbookAreaId, {
          alternatives: [{ ...afterSeconds(0), conditions: { mode: 'all', conditions: [
            { type: 'in-area', entityId: knight.id, areaId: guestbookAreaId },
          ] } }],
        }),
      },
    }, {
      title: zh ? '去西廊读账本' : 'Read the west gallery guestbook',
      description: zh ? '穿过酒馆侧门，到西廊靠窗的木桌前查最近一页。也可以直接继续调查采石场。'
        : 'Go to the table by the west gallery window and read the last page, or continue investigating the quarry.',
    })
    g.chain(g.start(), ask)
    g.chain(
      g.port(ask, 'talk'),
      g.say('ask-mara-say', [
        {
          id: 'mara-ledger-roland',
          speakerId: knight.id,
          durationSeconds: 4.2,
          text: zh ? '玛拉，门外那个自称使者的人，这两天在酒馆里还露过什么马脚吗？' : 'Mara, did that self-styled envoy let anything slip during his stay here?',
        },
        {
          id: 'mara-ledger-reply',
          speakerId: innkeeper.id,
          durationSeconds: 5.2,
          text: zh ? '去西廊靠窗的木桌，翻账本的最后一页。那人傍晚总往屋后的松林看。我只看到这些，剩下的你自己判断。' : 'Look at the last page of the guestbook on the table by the west gallery window. He always looked toward the pines at dusk. That is all I saw.',
        },
        {
          id: 'mara-ledger-heal',
          speakerId: innkeeper.id,
          durationSeconds: 4.2,
          text: zh ? '如果真打起来，别硬扛。我把伤药备在手边，随时替你们兜底。' : 'If steel is drawn, don’t be reckless. I have bandages ready and will keep you standing.',
        },
      ], { title: zh ? '向玛拉打听使者来历' : 'Ask Mara About the Envoy' }),
      desk,
    )
    g.chain(
      g.port(desk, 'read'),
      g.acts('ask-mara-act', [
        {
          type: 'grant-clue',
          entityId: knight.id,
          clue: {
            id: 'gray-raven-mara-ledger',
            text: zh ? '宿客记录记着使者用黑岩新铸银币结账。玛拉还看见他几次望向酒馆后方的松林。' : 'The guestbook records freshly minted Blackrock silver. Mara also saw the envoy looking toward the pines behind the inn.',
            kind: 'rumor',
            confidence: 0.9,
            tags: zh ? ['宿客记录', '黑岩银币', '后方林线', '玛拉'] : ['guestbook', 'Blackrock silver', 'pine line', 'Mara'],
          },
        },
        {
          type: 'add-story',
          title: zh ? '支线 · 玛拉的宿客名录' : 'Side Story · Mara’s Guestbook',
          body: zh
            ? '罗兰在西廊木桌前翻到最后一页：陌生使者付的是黑岩新铸银币。再想想玛拉提到的松林，他把这两件事记在心上。'
            : 'At the west gallery table, Roland turns to the last page. The stranger paid in newly minted Blackrock silver. He remembers what Mara said about the pines.',
          characterIds: [innkeeper.id, knight.id],
        },
      ]),
    )
    return g.build()
  }

  return {
    id: 'scenario-border-tavern',
    title: plan.title,
    category: zh ? '剧情场景' : 'Story Scene',
    description: zh
      ? '包含灰鸦酒馆、6 名具名角色（含 2 名随剧情登场的隐藏角色）、两处隐藏建筑、三条战前策略分支与两条可选支线。可用“显影”提前编辑所有隐藏要素。'
      : 'Includes the Gray Raven Tavern, six named characters (two revealed by the story), two hidden buildings, three tactical pre-fight branches, and two optional side stories. Reveal mode keeps every hidden element editable.',
    plan,
    world,
    scenario: {
      id: 'scenario-border-tavern-runtime',
      assetId: 'scenario-border-tavern',
      title: zh ? '没有归来的商队' : 'The Caravan That Never Returned',
      description: zh
        ? '由罗兰调查北路的断箭线索，揭开黑岩使者的阴谋、守住灰鸦酒馆，并解救采石场里的商队幸存者。'
        : 'Guide Roland through the broken-arrow clue, expose the Blackrock Envoy, defend the Gray Raven Tavern, and rescue the quarry survivor.',
      processedEventIds: [],
      priority: 100,
      mutexGroup: 'gray-raven-story',
      authoringVersion: 9,
      graph: grayRavenMainGraph(),
      // Target the open approach, not the midpoint of the tower's bricks:
      // the latter can send a recruited party onto an obstructed supply deck.
      areas: [{
        id: raidApproachAreaId,
        name: zh ? '黑岩前哨入口' : 'Blackrock outpost approach',
        shape: { kind: 'box', minX: 5.5, maxX: 6.5, minZ: 8.5, maxZ: 9.5 },
      }],
    },
    additionalScenarios: [{
      id: 'scenario-border-tavern-eileen-companion-runtime',
      assetId: 'scenario-border-tavern-eileen-companion',
      title: zh ? '北路同行者' : 'Companion of the Northern Road',
      description: zh
        ? '可选剧情：与艾琳建立足够信任后再次交谈，邀请她作为同伴加入调查。忽略这条流程不会阻碍主线。'
        : 'Optional story: earn Eileen’s trust, then talk again and invite her to join the investigation. Ignoring this flow never blocks the main story.',
      castEntityIds: [knight.id, archer.id],
      processedEventIds: [],
      priority: 60,
      mutexGroup: 'gray-raven-story',
      authoringVersion: 5,
      graph: eileenCompanionGraph(),
    },
    {
      id: 'scenario-border-tavern-mara-ledger-runtime',
      assetId: 'scenario-border-tavern-mara-ledger',
      title: zh ? '老板娘的旧账本' : 'Mara’s Guestbook',
      description: zh
        ? '可选剧情：查明断箭线索后向玛拉打听黑岩使者的底细，获取酒馆宿客记录与后勤提醒。'
        : 'Optional story: ask Mara about the envoy after learning the broken-arrow clue to uncover her guestbook notes.',
      castEntityIds: [knight.id, innkeeper.id],
      processedEventIds: [],
      priority: 50,
      mutexGroup: 'gray-raven-story',
      authoringVersion: 2,
      graph: maraLedgerGraph(),
      areas: [{
        id: guestbookAreaId,
        name: zh ? '西廊账桌' : 'West gallery guestbook',
        waypointY: .4,
        shape: { kind: 'box', minX: -9, maxX: -7, minZ: 1.5, maxZ: 2.5, minY: .35, maxY: .46 },
      }],
    }],
  }
}

function createWorldEntityDefinition(
  definitionId: string,
  options: Parameters<typeof createWorldEntity>[1],
) {
  const definition = worldEntityDefinitionById.get(definitionId)
  if (!definition) throw new Error(`Missing world entity definition: ${definitionId}`)
  return createWorldEntity(definition, options)
}

const createSiegeTeamBattleScenario = (locale: Locale): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const prompt = zh ? '红蓝要塞 5v5 攻城团战' : 'Red vs Blue 5v5 fortress siege team battle'

  // The two bases reflect across x=0, matching the roster. The rear lanterns
  // sit a stud off each approach; the old east lamp overlapped the red spawn.
  const gatehouse = (team: 'blue' | 'red') => {
    const west = team === 'blue'
    const x = west ? -10 : 8
    const lampX = west ? -12 : 11
    const stone = west ? 'gray' : 'black'
    return [-1, 1].flatMap((side) => {
      const tower = side < 0 ? -9 : 5
      const wall = side < 0 ? -5 : 1
      const lamp = side < 0 ? -3 : 2
      return [
        makeBrick('brick-2x4', stone, x, 0, tower, 1),
        makeBrick('brick-2x4', stone, x, 1.2, tower, 1),
        makeBrick('brick-1x2', 'tan', x, 2.4, tower),
        makeBrick('brick-2x2', 'black', x, 2.4, tower + 1),
        makeBrick('brick-1x2', 'tan', x, 2.4, tower + 3),
        makeBrick('brick-2x4', team, x, 3.6, tower, 1),
        makeBrick('slope-2x2', team, x, 4.8, tower),
        makeBrick('slope-2x2', team, x, 4.8, tower + 2, 2),
        // Low wing and coping stop short of the two-stud axial passage.
        makeBrick('brick-2x4', stone, x, 0, wall, 1),
        makeBrick('brick-2x4', 'tan', x, 1.2, wall, 1),
        makeBrick('tile-1x2', team, west ? x + 1 : x, 2.4, wall + 1, 1),
        makeBrick('brick-1x1', 'brown', lampX, 0, lamp),
        makeBrick('brick-1x1', team, lampX, 1.2, lamp),
        makeBrick('round-1x1-plate', west ? 'yellow' : 'orange', lampX, 2.4, lamp),
      ]
    })
  }
  const blueFortress = gatehouse('blue')
  const redSiegeCamp = gatehouse('red')

  // Two neutral ruins, with the high stone on the centerline rather than
  // offset toward one team. Keep the full six-stud lane between the paving.
  const centerCover = [-5, 5].flatMap(z => [
    makeBrick('plate-4x6', 'tan', -3, 0, z - 2),
    makeBrick('brick-2x4', 'gray', -2, 0.4, z - 1),
    makeBrick('brick-2x4', 'lego-28', -2, 1.6, z - 1),
    makeBrick('slope-2x2', 'gray', -1, 2.8, z - 1, z < 0 ? 2 : 0),
    makeBrick('tile-1x2', 'lego-72', -2, 2.8, z - 1, 1),
    makeBrick('tile-1x2', 'lego-72', 1, 2.8, z - 1, 1),
  ])

  const bricks = [...blueFortress, ...centerCover, ...redSiegeCamp]
  const plan = {
    id: 'scenario-siege-team-battle-plan',
    title: zh ? '红蓝要塞团战 (5v5)' : 'Red vs Blue Fortress Siege (5v5)',
    prompt,
    source: 'template-local' as const,
    bricks,
    steps: createSingleBrickSteps(bricks),
    structures: [
      {
        id: 'scenario-siege-blue-fortress',
        name: zh ? '蓝方要塞城墙' : 'Blue Fortress Wall',
        description: zh ? '蓝方守军依托的石砌城墙与箭塔。' : 'Stone battlements and watchtowers held by the Blue defenders.',
        brickIds: blueFortress.map((b) => b.id),
      },
      {
        id: 'scenario-siege-center-cover',
        name: zh ? '中场残垣掩体' : 'Central Ruined Cover',
        description: zh ? '战场中央可供双方拉扯与破坏的石墙掩体。' : 'Destructible central stone barricades between the two lines.',
        brickIds: centerCover.map((b) => b.id),
      },
      {
        id: 'scenario-siege-red-camp',
        name: zh ? '红方攻城营垒' : 'Red Siege Barricades',
        description: zh ? '红方攻城军的玄石拒马与哨塔。' : 'Obsidian barricades and crimson siege towers of the Red force.',
        brickIds: redSiegeCamp.map((b) => b.id),
      },
    ],
  }

  // 5v5 balanced roster: 2 knights, 1 archer, 1 priest, 1 catapult per side
  const blueKnight1 = createWorldEntityDefinition('knight', {
    id: 'battle-blue-knight-1',
    name: zh ? '罗兰' : 'Roland',
    description: zh ? '蓝方先锋骑士，带头守卫城门。' : 'Blue vanguard knight defending the fortress gate.',
    factionId: 'blue',
    controller: 'player',
    transform: { x: -5, z: -2, rotationRadians: Math.PI / 2 },
  })
  const blueKnight2 = createWorldEntityDefinition('knight', {
    id: 'battle-blue-knight-2',
    name: zh ? '盖文' : 'Gawain',
    description: zh ? '蓝方重盾骑士，掩护侧翼。' : 'Blue shield knight guarding the southern flank.',
    factionId: 'blue',
    transform: { x: -5, z: 2, rotationRadians: Math.PI / 2 },
  })
  const blueArcher = createWorldEntityDefinition('archer', {
    id: 'battle-blue-archer',
    name: zh ? '艾琳' : 'Eileen',
    description: zh ? '蓝方神射手，从后排提供精准火力压制。' : 'Blue marksman providing ranged cover from the rear.',
    factionId: 'blue',
    transform: { x: -13, z: -1, rotationRadians: Math.PI / 2 },
  })
  const bluePriest = createWorldEntityDefinition('priest', {
    id: 'battle-blue-priest',
    name: zh ? '玛拉' : 'Mara',
    description: zh ? '蓝方圣光牧师，负责治疗前排骑士。' : 'Blue priest supporting the frontline with holy healing.',
    factionId: 'blue',
    transform: { x: -12, z: 1, rotationRadians: Math.PI / 2 },
  })
  const blueCatapult = createWorldEntityDefinition('catapult', {
    id: 'battle-blue-catapult',
    name: zh ? '蓝方投石车' : 'Blue Catapult',
    description: zh ? '蓝方守城重型投石车。' : 'Blue heavy siege catapult.',
    factionId: 'blue',
    transform: { x: -17, z: 0, rotationRadians: Math.PI / 2 },
  })

  const redKnight1 = createWorldEntityDefinition('knight', {
    id: 'battle-red-knight-1',
    name: zh ? '黑岩队长' : 'Blackrock Captain',
    description: zh ? '红方攻城先锋队长。' : 'Red siege vanguard captain.',
    factionId: 'red',
    transform: { x: 5, z: -2, rotationRadians: -Math.PI / 2 },
  })
  const redKnight2 = createWorldEntityDefinition('knight', {
    id: 'battle-red-knight-2',
    name: zh ? '赤铁卫士' : 'Crimson Guard',
    description: zh ? '红方突击重装骑士。' : 'Red assault knight.',
    factionId: 'red',
    transform: { x: 5, z: 2, rotationRadians: -Math.PI / 2 },
  })
  const redArcher = createWorldEntityDefinition('archer', {
    id: 'battle-red-archer',
    name: zh ? '暗影射手' : 'Shadow Archer',
    description: zh ? '红方远程弓箭手。' : 'Red ranged archer.',
    factionId: 'red',
    transform: { x: 13, z: -1, rotationRadians: -Math.PI / 2 },
  })
  const redPriest = createWorldEntityDefinition('priest', {
    id: 'battle-red-priest',
    name: zh ? '红衣祭司' : 'Crimson Priest',
    description: zh ? '红方战地祭司，为攻城部队续航。' : 'Red field priest keeping the besiegers in the fight.',
    factionId: 'red',
    transform: { x: 12, z: 1, rotationRadians: -Math.PI / 2 },
  })
  const redCatapult = createWorldEntityDefinition('catapult', {
    id: 'battle-red-catapult',
    name: zh ? '红方投石车' : 'Red Catapult',
    description: zh ? '红方攻城重型投石车。' : 'Red heavy siege catapult.',
    factionId: 'red',
    transform: { x: 17, z: 0, rotationRadians: -Math.PI / 2 },
  })

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: false,
    randomSeed: 90551,
    entities: [
      blueKnight1,
      blueKnight2,
      blueArcher,
      bluePriest,
      blueCatapult,
      redKnight1,
      redKnight2,
      redArcher,
      redPriest,
      redCatapult,
    ],
  }

  return {
    id: 'scenario-siege-team-battle',
    title: zh ? '红蓝要塞团战 (5v5)' : 'Red vs Blue Siege (5v5)',
    category: zh ? '团战场景' : 'Team Battle',
    description: zh
      ? '内置双方要塞城墙、中场掩体与 5v5 全职业编队（双骑士 + 弓箭手 + 牧师 + 投石车），载入即可开打并支持一键复原战场。'
      : 'Destructible twin fortresses, central cover, and balanced 5v5 squads (2 Knights, Archer, Priest, Catapult) with one-click battle reset.',
    plan,
    world,
  }
}

const createCastleSiegeScenario = (locale: Locale): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const title = zh ? '大型城堡攻防战 (200人)' : 'Grand Castle Siege (200 Units)'
  const prompt = zh ? '有可破坏城门、双层防线和城墙弓手的积木要塞' : 'A brick fortress with destructible gates, two defensive lines and rampart archers'

  type Bricks = ReturnType<typeof makeBrick>[]
  type Footprint = [minX: number, maxX: number, minZ: number, maxZ: number]
  const courseHeight = 1.2
  const frontCourses = 7
  const towerCourses = 10
  const innerCourses = 6
  const returnCourses = 6
  const flankTurretX: [number, number] = [-42, -36]
  const cornerCourses = 9
  const keepCourses = 13
  const outpostCourses = 5
  const frontFace = -22
  const innerFace = -42
  const towerFace = -18
  const cornerFace = -60
  const keepFace = -52
  const outpostFace = -12
  const castleWall: Bricks = []

  const layCourse = (
    bricks: Bricks,
    [minX, maxX, minZ, maxZ]: Footprint,
    course: number,
    color: Parameters<typeof makeBrick>[1],
  ) => {
    // Alternate the bond so the 4-stud walls cannot split along stacked seams.
    const rotated = course % 2 === 1
    const longStart = rotated ? minZ : minX
    const longEnd = rotated ? maxZ : maxX
    const shortStart = rotated ? minX : minZ
    const shortEnd = rotated ? maxX : maxZ
    for (let short = shortStart; short < shortEnd;) {
      const width = Math.min(2, shortEnd - short)
      for (let long = longStart; long < longEnd;) {
        const length = Math.min(4, longEnd - long)
        const brickId = `brick-${Math.min(width, length)}x${Math.max(width, length)}`
        bricks.push(makeBrick(brickId, color, rotated ? short : long, course * courseHeight,
          rotated ? long : short, Number(length < width ? !rotated : rotated)))
        long += length
      }
      short += width
    }
  }

  const masonryColor = (course: number, courses: number) =>
    course === 0 ? 'black' : course === courses - 1 || course === 2 ? 'tan' : 'gray'

  const stack = (bricks: Bricks, footprint: Footprint, courses: number) => {
    for (let course = 0; course < courses; course += 1) {
      layCourse(bricks, footprint, course, masonryColor(course, courses))
    }
  }

  const addMerlon = (x: number, z: number, courses: number, rotation = 1, color: Parameters<typeof makeBrick>[1] = 'tan') => {
    castleWall.push(makeBrick('brick-1x2', color, x, courses * courseHeight, z, rotation))
  }

  const addLintels = (minX: number, maxX: number, lintelZ: number, course: number) => {
    for (let x = minX; x < maxX; x += 2) {
      castleWall.push(makeBrick('brick-2x8', 'lego-72', x, course * courseHeight, lintelZ, 1))
    }
  }

  const addPortalTrim = (face: number, z: number, width: number, jambCourses: number) => {
    for (let course = 0; course < jambCourses; course += 1) {
      for (const jamb of [z - 1, z + width]) {
        castleWall.push(makeBrick('brick-1x2', 'tan', face, course * courseHeight, jamb))
      }
    }
    for (const shoulder of [z - 1, z + width - 1]) {
      castleWall.push(makeBrick('brick-2x2', 'tan', face, jambCourses * courseHeight, shoulder))
    }
    addLintels(face, face + 2, z - (8 - width) / 2, jambCourses + 1)
  }

  const addButtress = (face: number, z: number, bricks = castleWall, stepped = true) => {
    for (let course = 0; course < 4; course += 1) {
      bricks.push(makeBrick(stepped && course < 2 ? 'brick-2x4' : 'brick-2x2',
        course === 0 ? 'black' : course === 3 ? 'tan' : 'gray', face, course * courseHeight, z))
    }
  }

  const addRoofBattlements = (minX: number, maxX: number, minZ: number, maxZ: number, courses: number, trim: Parameters<typeof makeBrick>[1]) => {
    for (let z = minZ; z + 2 <= maxZ; z += 4) {
      addMerlon(minX, z, courses, 1, trim)
      addMerlon(maxX - 1, z, courses, 1, trim)
    }
    for (let x = minX + 2; x + 2 <= maxX - 1; x += 4) {
      addMerlon(x, minZ, courses, 0, trim)
      addMerlon(x, maxZ - 1, courses, 0, trim)
    }
  }

  const addFlankTurret = (sideZ: number, north: boolean) => {
    const [minX, maxX] = flankTurretX
    const minZ = north ? sideZ - 4 : sideZ + 4
    const maxZ = minZ + 4
    stack(castleWall, [minX, maxX, minZ, maxZ], returnCourses)
    // Tie the turret into the outside stud of the parapet. The inner three
    // studs of the wall remain open for the route down from the rear tower.
    const outsideEdge = north ? minZ : maxZ - 1
    layCourse(castleWall, [minX, maxX, outsideEdge, outsideEdge + 1], returnCourses, 'tan')
    for (let x = minX; x < maxX; x += 2) {
      castleWall.push(makeBrick('brick-2x4', 'tan', x, returnCourses * courseHeight, north ? minZ + 1 : minZ - 1, 1))
    }
    for (let course = returnCourses + 1; course <= returnCourses + 3; course += 1) {
      layCourse(castleWall, [minX, minX + 2, minZ, maxZ], course, 'gray')
      layCourse(castleWall, [maxX - 2, maxX, minZ, maxZ], course, 'gray')
      // A recessed dark bay between the two stone piers reads as a slit from either flank.
      layCourse(castleWall, [minX + 2, maxX - 2, minZ + 1, maxZ - 1], course, 'black')
    }
    layCourse(castleWall, [minX, maxX, minZ, maxZ], returnCourses + 4, 'tan')
    for (const x of [minX, minX + 2, minX + 4]) {
      const y = (returnCourses + 5) * courseHeight
      // The high stud rows meet on the ridge, not on the outside eaves.
      castleWall.push(makeBrick('slope-2x2', 'blue', x, y, minZ))
      castleWall.push(makeBrick('slope-2x2', 'blue', x, y, maxZ - 2, 2))
    }
  }

  const gateOpenings = [
    { id: 'scenario-castle-siege-north-gate', z: -26, width: 4, name: zh ? '北侧门' : 'North Sally Port' },
    { id: 'scenario-castle-siege-gate', z: -3, width: 6, name: zh ? '城堡主门' : 'Castle Main Gate' },
    { id: 'scenario-castle-siege-south-gate', z: 22, width: 4, name: zh ? '南侧门' : 'South Sally Port' },
  ]
  const wallBreachSites = [
    { id: 'scenario-castle-siege-north-curtain', z: -20, width: 8, name: zh ? '北段城墙' : 'North Curtain Wall', bricks: [] as Bricks },
    { id: 'scenario-castle-siege-south-curtain', z: 12, width: 8, name: zh ? '南段城墙' : 'South Curtain Wall', bricks: [] as Bricks },
  ]

  // The two curtain sections have their own masonry down to ground level, so
  // bombardment can open a lane without bringing down the neighboring gate.
  const layFrontSpan = (minZ: number, maxZ: number, deck: boolean) => {
    const lay = (bricks: Bricks, from: number, to: number) => {
      if (from >= to) return
      const footprint: Footprint = [-26, frontFace, from, to]
      if (deck) layCourse(bricks, footprint, frontCourses - 1, 'tan')
      else stack(bricks, footprint, frontCourses - 1)
    }
    let from = minZ
    for (const site of wallBreachSites) {
      if (site.z < minZ || site.z + site.width > maxZ) continue
      lay(castleWall, from, site.z)
      lay(site.bricks, site.z, site.z + site.width)
      from = site.z + site.width
    }
    lay(castleWall, from, maxZ)
  }

  // Stone lintels bear on the surrounding masonry, above the breakable timber.
  let pierStart = -32
  let deckStart = -32
  for (const gate of gateOpenings) {
    const lintelZ = gate.z - (8 - gate.width) / 2
    layFrontSpan(pierStart, gate.z, false)
    layFrontSpan(deckStart, lintelZ, true)
    addLintels(-26, frontFace, lintelZ, frontCourses - 1)
    addPortalTrim(frontFace, gate.z, gate.width, gate.width === 6 ? 5 : 4)
    pierStart = gate.z + gate.width
    deckStart = lintelZ + 8
  }
  layFrontSpan(pierStart, 32, false)
  layFrontSpan(deckStart, 32, true)

  const gates = gateOpenings.map((gate) => {
    const bricks: Bricks = []
    const mainGate = gate.width === 6
    for (let course = 0; course < (mainGate ? 5 : 4); course += 1) {
      // One dark strap on the side doors; two straps and distinct timber
      // leaves on the main door. Keep exactly the existing breakable pieces.
      for (const leafZ of mainGate ? [gate.z, gate.z + 3] : [gate.z]) {
        const strapped = course === 1 || (mainGate && course === 3)
        const color = strapped ? 'black' : leafZ === gate.z ? 'brown' : 'lego-70'
        for (const depth of [2, 4]) {
          bricks.push(makeBrick(mainGate ? 'brick-2x3' : 'brick-2x4', color, frontFace - depth, course * courseHeight, leafZ, 1))
        }
      }
    }
    return { ...gate, bricks }
  })

  // The side walks enclose the courtyard and terminate at the rear corner towers.
  const cornerStarts = [-34, 28]
  for (const z of cornerStarts) {
    stack(castleWall, [-66, cornerFace, z, z + 6], cornerCourses)
    addRoofBattlements(-66, cornerFace, z, z + 6, cornerCourses, 'blue')
    const sideZ = z < 0 ? z : z + 2
    stack(castleWall, [cornerFace, -26, sideZ, sideZ + 4], returnCourses)
    addFlankTurret(sideZ, z < 0)
    // Three brick-height risers link the roof opening to the side walk.
    for (let tread = 0; tread < 2; tread += 1) {
      const x = cornerFace + tread * 2
      for (let course = returnCourses; course < cornerCourses - tread - 1; course += 1) {
        layCourse(castleWall, [x, x + 2, sideZ, sideZ + 4], course, 'tan')
      }
    }
    for (let x = cornerFace + 4; x < -26; x += 4) {
      if (x + 2 <= flankTurretX[0] || x >= flankTurretX[1]) {
        addMerlon(x, z < 0 ? sideZ : sideZ + 3, returnCourses, 0)
      }
    }
  }
  stack(castleWall, [-66, -62, -28, 28], returnCourses)
  for (let z = -28; z < 28; z += 4) addMerlon(-66, z, returnCourses)

  // Give the inner wall one off-center passage with a supported deck above it.
  stack(castleWall, [-46, innerFace, -30, 8], innerCourses - 1)
  stack(castleWall, [-46, innerFace, 12, 30], innerCourses - 1)
  layCourse(castleWall, [-46, innerFace, -30, 6], innerCourses - 1, 'tan')
  layCourse(castleWall, [-46, innerFace, 14, 30], innerCourses - 1, 'tan')
  addLintels(-46, innerFace, 6, innerCourses - 1)
  for (let z = -30; z < 30; z += 4) addMerlon(innerFace - 1, z, innerCourses)
  // Low shoulders flank the inner passage and leave its center open.
  for (const z of [4, 14]) stack(castleWall, [innerFace, -37, z, z + 2], 2)

  // The hollow keep has a walkable roof spanning its side walls and a raised entry.
  stack(castleWall, [-62, keepFace, -8, -6], keepCourses - 1)
  stack(castleWall, [-62, keepFace, 6, 8], keepCourses - 1)
  stack(castleWall, [-62, -60, -6, 6], keepCourses - 1)
  stack(castleWall, [-54, keepFace, -6, -2], 6)
  stack(castleWall, [-54, keepFace, 2, 6], 6)
  addLintels(-54, keepFace, -4, 6)
  for (const z of [-6, 4]) layCourse(castleWall, [-54, keepFace, z, z + 2], 6, 'gray')
  for (let course = 7; course < keepCourses - 1; course += 1) {
    if (course === 8 || course === 9) {
      for (const z of [-6, -2, 2]) {
        layCourse(castleWall, [-54, -53, z, z + 4], course, 'black')
        layCourse(castleWall, [-53, keepFace, z, z + 1], course, 'tan')
        layCourse(castleWall, [-53, keepFace, z + 3, z + 4], course, 'tan')
      }
    } else {
      layCourse(castleWall, [-54, keepFace, -6, 6], course, course === 10 ? 'tan' : 'gray')
    }
  }
  const roofY = (keepCourses - 1) * courseHeight
  for (let z = -6; z < 6; z += 2) {
    castleWall.push(makeBrick('brick-2x8', 'gray', -61, roofY, z))
    for (const edge of [-62, -53]) castleWall.push(makeBrick('brick-1x2', 'tan', edge, roofY, z, 1))
  }
  for (const z of [-8, 6]) layCourse(castleWall, [-62, keepFace, z, z + 2], keepCourses - 1, 'tan')
  addRoofBattlements(-62, keepFace, -8, 8, keepCourses, 'blue')
  // The upper keep has a recessed front gallery under a layered blue roof.
  const galleryBase = keepCourses
  layCourse(castleWall, [-60, -54, -4, 4], galleryBase, 'tan')
  for (let course = galleryBase + 1; course <= galleryBase + 3; course += 1) {
    layCourse(castleWall, [-60, -58, -4, 4], course, 'gray')
    for (const z of [-4, 2]) {
      layCourse(castleWall, [-58, -54, z, z + 2], course, course === galleryBase + 3 ? 'tan' : 'gray')
    }
    layCourse(castleWall, [-58, -56, -2, 2], course, 'blue')
  }
  const roofBase = galleryBase + 4
  addLintels(-60, -54, -4, roofBase)
  const upperRoof: Footprint[] = [
    [-60, -54, -4, 4],
    [-59, -55, -3, 3],
    [-58, -56, -2, 2],
    [-58, -56, -1, 1],
  ]
  upperRoof.forEach((footprint, index) => layCourse(castleWall, footprint, roofBase + 1 + index, index === 3 ? 'tan' : 'blue'))
  castleWall.push(makeBrick('brick-1x1', 'yellow', -58, (roofBase + 5) * courseHeight, -1))
  castleWall.push(makeBrick('brick-1x1', 'yellow', -57, (roofBase + 5) * courseHeight, -1))
  addPortalTrim(keepFace, -2, 4, 4)
  castleWall.push(makeBrick('brick-2x4', 'gray', keepFace, 0, -2, 1))
  castleWall.push(makeBrick('plate-2x4', 'gray', keepFace + 2, 0, -2, 1))
  for (const z of [-8, 6]) addButtress(keepFace, z)

  // The gate towers project over stepped bases, with blue masonry emblems on their fronts.
  const towerStarts = [-10, 4]
  for (const z of towerStarts) {
    for (let course = 0; course < frontCourses; course += 1) {
      if (course < 2 || course > 4) {
        layCourse(castleWall, [frontFace, towerFace, z, z + 6], course, course === 0 ? 'black' : course === 5 ? 'tan' : 'gray')
        continue
      }
      layCourse(castleWall, [frontFace, towerFace - 2, z, z + 6], course, 'gray')
      for (const offset of [0, 2, 4]) {
        if (offset === 2 && course !== 3) {
          for (const dx of [0, 1]) for (const dz of [0, 1]) {
            castleWall.push(makeBrick('brick-1x1', 'lego-272', towerFace - 2 + dx, course * courseHeight, z + offset + dz))
          }
        } else {
          castleWall.push(makeBrick('brick-2x2', offset === 2 ? 'lego-14' : 'tan',
            towerFace - 2, course * courseHeight, z + offset))
        }
      }
    }
    for (let course = frontCourses; course < towerCourses; course += 1) {
      layCourse(castleWall, [-24, towerFace, z, z + 6], course, course === towerCourses - 2 ? 'blue' : 'tan')
    }
    addRoofBattlements(-24, towerFace, z, z + 6, towerCourses, 'blue')
    for (const edge of [z, z + 4]) addButtress(towerFace, edge, castleWall, false)
  }
  for (let z = -32; z < 32; z += 4) {
    if (towerStarts.every((start) => z + 2 <= start || z >= start + 6)) {
      const site = wallBreachSites.find((item) => z >= item.z && z + 2 <= item.z + item.width)
      if (site) site.bricks.push(makeBrick('brick-1x2', 'tan', frontFace - 1, frontCourses * courseHeight, z, 1))
      else addMerlon(frontFace - 1, z, frontCourses)
    }
  }
  for (const z of [-32, 30]) addButtress(frontFace, z)
  // Keep the crest between the two firing lanes over the main arch.
  layCourse(castleWall, [frontFace, frontFace + 2, 0, 2], frontCourses, 'blue')
  layCourse(castleWall, [frontFace, frontFace + 2, 0, 2], frontCourses + 1, 'tan')
  castleWall.push(makeBrick('plate-1x2', 'yellow', frontFace + 1, (frontCourses + 2) * courseHeight, 0, 1))
  addButtress(frontFace, -18, wallBreachSites[0].bricks)
  addButtress(frontFace, 16, wallBreachSites[1].bricks)

  const outpostStarts = [-22, 5, 18]
  const forwardOutposts = outpostStarts.map((z, index) => {
    const bricks: Bricks = []
    for (let course = 0; course < outpostCourses; course += 1) {
      layCourse(bricks, [outpostFace - 4, outpostFace, z - 1, z + 5], course,
        course < 2 ? 'black' : course === outpostCourses - 1 ? 'tan' : 'brown')
    }
    for (const edge of [z - 1, z + 3]) {
      bricks.push(makeBrick('brick-1x2', 'blue', outpostFace - 1, outpostCourses * courseHeight, edge, 1))
    }
    return { id: `scenario-castle-siege-outpost-${index + 1}`, bricks }
  })
  const barricades = [-16, -10, 6, 12].map((z, index) => ({
    id: `scenario-castle-siege-barricade-${index + 1}`,
    z,
    bricks: [
      makeBrick('brick-2x4', 'brown', -11, 0, z, 1),
      makeBrick('brick-2x4', 'black', -11, courseHeight, z, 1),
    ],
  }))

  // Span each pair of existing camp piers with a striped shelter. Every new
  // support is on an existing red block; the lane beneath the beam stays open
  // to y=7.2. No new ground footprint, objectives or moulds in the 200-unit map.
  const battlefieldCover: Bricks = []
  for (const middle of [-30, 30]) {
    for (const z of [middle - 4, middle + 4]) {
      battlefieldCover.push(
        makeBrick('brick-2x4', 'black', 10, 0, z - 2, 1),
        makeBrick('brick-2x4', 'red', 10, 1.2, z - 2, 1),
        makeBrick('brick-2x2', 'red', 10, 2.4, z - 1),
        makeBrick('brick-2x2', 'brown', 10, 3.6, z - 1),
        makeBrick('brick-2x2', 'brown', 10, 4.8, z - 1),
        makeBrick('brick-2x2', 'tan', 10, 6, z - 1),
      )
    }
    battlefieldCover.push(makeBrick('brick-2x8', 'brown', 10, 7.2, middle - 4, 1))
    for (let z = middle - 4; z < middle + 4; z += 2) {
      const cloth = z === middle - 2 ? 'white' : 'red'
      battlefieldCover.push(
        makeBrick('brick-2x4', 'tan', 9, 8.4, z),
        makeBrick('slope-2x2', cloth, 9, 9.6, z, 3),
        makeBrick('slope-2x2', cloth, 11, 9.6, z, 1),
      )
    }
  }
  for (const z of [-34, -26, 30, 22]) {
    battlefieldCover.push(
      makeBrick('brick-1x1', 'red', 14, 0, z),
      makeBrick('brick-1x1', 'red', 14, 1.2, z),
      makeBrick('round-1x1-plate', 'orange', 14, 2.4, z),
    )
  }

  const bricks = [...castleWall, ...[...gates, ...wallBreachSites, ...forwardOutposts, ...barricades].flatMap(({ bricks }) => bricks), ...battlefieldCover]
  const plan = {
    id: 'scenario-castle-siege-plan',
    title,
    prompt,
    source: 'template-local' as const,
    bricks,
    steps: createSingleBrickSteps(bricks),
    structures: [
      ...gates.map(({ id, name, bricks }) => ({
        id,
        name,
        description: zh ? '可单独攻破的木门，上方走道由两侧石墙承托。' : 'A separately breachable timber gate beneath a stone walkway supported by the piers.',
        brickIds: bricks.map((brick) => brick.id),
      })),
      ...wallBreachSites.map(({ id, name, bricks }) => ({
        id,
        name,
        description: zh ? '可被投石车轰开，成为通往庭院的另一条入口。' : 'Catapults can breach this wall to open a second route into the courtyard.',
        brickIds: bricks.map((brick) => brick.id),
      })),
      ...forwardOutposts.map(({ id, bricks }, index) => ({
        id,
        name: zh ? `前哨木塔 ${index + 1}` : `Forward Watchtower ${index + 1}`,
        description: zh ? '靠近主墙、由两名弓手驻守的石基木塔。' : 'A stone-footed outpost near the rampart, manned by two archers.',
        brickIds: bricks.map((brick) => brick.id),
      })),
      ...barricades.map(({ id, bricks }, index) => ({
        id,
        name: zh ? `木质拒马 ${index + 1}` : `Timber Barricade ${index + 1}`,
        description: zh ? '城外可拆毁的木质路障。' : 'A destructible barrier outside the fortress.',
        brickIds: bricks.map((brick) => brick.id),
      })),
      {
        id: 'scenario-castle-siege-walls',
        name: zh ? '内外城墙与堡垒' : 'Outer & Inner Fortress Walls',
        description: zh ? '双门楼、后角塔和中央主堡，内墙通道与主门错开。' : 'Twin gate towers, rear corner towers and a central keep, with an offset passage through the inner wall.',
        brickIds: castleWall.map((b) => b.id),
      },
      {
        id: 'scenario-castle-siege-field',
        name: zh ? '红方攻城营地' : 'Red Siege Camp',
        description: zh ? '红白篷顶标出南北两座营棚，棚下通路与后排灯柱之间留有空地。' : 'Twin red and white shelters mark the camp flanks, with open passages beside the lanterns.',
        brickIds: battlefieldCover.map((b) => b.id),
      },
    ],
  }

  const archerAt = (id: string, name: string, x: number, z: number, courses: number) =>
    createWorldEntityDefinition('archer', {
      id: `siege-blue-${id}`,
      name,
      factionId: 'blue',
      transform: { x, y: courses * courseHeight, z, rotationRadians: Math.PI / 2 },
    })

  const blueForwardArchers = outpostStarts.flatMap((z, index) =>
    [z + 1.15, z + 2.85].map((position, slot) => {
      const number = index * 2 + slot + 1
      return archerAt(`tower-archer-${number}`, zh ? `前哨弓手${number}` : `Outpost Archer ${number}`,
        outpostFace - 2, position, outpostCourses)
    }))

  const blueWallArchers = [-29, -25, -21, -17, -13, -1, 3, 11, 15, 19, 23, 27].map((z, index) =>
    archerAt(`wall-archer-${index + 1}`, zh ? `城墙弓手${index + 1}` : `Wall Archer ${index + 1}`,
      frontFace - 1.75, z, frontCourses))

  const blueCitadelArchers = [-23, -7, 1, 15].map((z, index) =>
    archerAt(`citadel-archer-${index + 1}`, zh ? `内城弓手${index + 1}` : `Citadel Archer ${index + 1}`,
      innerFace - 1.75, z, innerCourses))

  const blueRearArchers = cornerStarts.map((z, index) =>
    archerAt(`rear-archer-${index + 1}`, zh ? `后塔弓手${index + 1}` : `Rear Tower Archer ${index + 1}`,
      cornerFace - 1.75, z + 3, cornerCourses))

  const blueMidWallArchers = towerStarts.flatMap((z, index) =>
    [z + 2, z + 4].map((postZ, slot) => {
      const number = index * 2 + slot + 1
      return archerAt(`midwall-archer-${number}`, zh ? `门楼弓手${number}` : `Gate Tower Archer ${number}`,
        towerFace - 1.75, postZ, towerCourses)
    }))

  const blueCourtyardArchers = [-29, -19, -10, -6, -2, 2, 6, 10, 19, 29].map((z, index) =>
    archerAt(`courtyard-archer-${index + 1}`, zh ? `庭院弓手${index + 1}` : `Courtyard Archer ${index + 1}`, -34.8, z, 0))

  const blueKnightCoords: Array<[number, number]> = [
    [-29, -27], [-29, -24], [-29, -21], [-29, -18], [-29, -14],
    [-29, -4], [-29, 0], [-29, 4],
    [-29, 14], [-29, 18], [-29, 21], [-29, 24], [-29, 27],
    [-48, 5], [-48, 9], [-48, 11], [-48, 14], [-48, 17],
    ...[-28, -20, -17.5, -10, -7, -4, -1, 2, 5, 8, 11, 19, 28].map((z): [number, number] => [-31.7, z]),
    ...[-27, -24, -21, -18, -15, -12, 12, 15, 18, 21, 24, 27].map((z): [number, number] => [-50.75, z]),
  ]
  const blueKnights = blueKnightCoords.map(([x, z], idx) => createWorldEntityDefinition('knight', {
    id: `siege-blue-knight-${idx + 1}`,
    name: idx === 0 ? (zh ? '守门主将·罗兰' : 'Commander Roland') : (zh ? `蓝方守军${idx + 1}` : `Blue Guard ${idx + 1}`),
    description: zh ? '分守三座城门、墙段和内城通道的蓝方骑士。' : 'Blue garrison knight defending the gates, curtains and inner passage.',
    factionId: 'blue',
    transform: { x, z, rotationRadians: Math.PI / 2 },
  }))
  const siegeMage = (factionId: 'red' | 'blue', index: number, x: number, z: number, y = 0) =>
    createWorldEntityDefinition('mage', {
      id: `siege-${factionId}-mage-${index + 1}`,
      name: zh ? `${factionId === 'blue' ? '高台' : '攻城'}法师${index + 1}` : `${factionId === 'blue' ? 'Parapet' : 'Siege'} Mage ${index + 1}`,
      description: zh ? '居高施放闪电链压制密集敌群。' : 'Unleashes chain lightning against clustered foes.',
      factionId,
      transform: { x, y, z, rotationRadians: (factionId === 'blue' ? 1 : -1) * Math.PI / 2 },
    })
  const blueMages = [-15, 9, -19, -3].map((z, index) => siegeMage('blue', index, innerFace - 1.75, z, innerCourses * courseHeight))

  const bluePriests = [-25, -17, -8, 0, 9, 18, 25, -29, 29].map((z, idx) => createWorldEntityDefinition('priest', {
    id: `siege-blue-priest-${idx + 1}`,
    name: zh ? `圣堂牧师${idx + 1}` : `Sanctuary Priest ${idx + 1}`,
    description: zh ? '在内城后排治疗并复活守军的蓝方牧师。' : 'Blue priest healing and reviving defenders.',
    factionId: 'blue',
    transform: { x: -40, z, rotationRadians: Math.PI / 2 },
  }))

  const blueBatteries = [
    { number: 1, x: -20, z: -36 },
    { number: 2, x: -34.5, z: -24 },
    { number: 3, x: -34.5, z: -14 },
    { number: 5, x: -33.5, z: 15 },
    { number: 6, x: -34.5, z: 24 },
    { number: 7, x: -20, z: 36 },
  ]
  const blueCatapults = blueBatteries.map(({ number, x, z }) => createWorldEntityDefinition('catapult', {
    id: `siege-blue-catapult-${number}`,
    name: zh ? `守城投石车${number}` : `Keep Catapult ${number}`,
    description: zh ? '从庭院和侧翼支援防线的守城投石车。' : 'Blue defense catapult covering the courtyard and flanks.',
    factionId: 'blue',
    transform: { x, z, rotationRadians: Math.PI / 2 },
  }))

  // Stagger the batteries in front of the camp mantlets, with room for each carriage to turn.
  const redCatapultPositions = [[-8, -30], [-7, -19.5], [-7, 1], [-5.5, 14], [-7, 27], [0, 33]]
  const redCatapults = redCatapultPositions.map(([x, z], idx) => createWorldEntityDefinition('catapult', {
    id: `siege-red-catapult-${idx + 1}`,
    name: idx === 2 ? (zh ? '破门投石车' : 'Gatebreaker Catapult')
      : idx === 5 ? (zh ? '南翼预备投石车' : 'Southern Reserve Catapult')
        : (zh ? `攻城投石车${idx + 1}` : `Siege Catapult ${idx + 1}`),
    description: zh ? '轰击前哨箭塔、城堡主门、侧门与加高城墙的重型投石车。' : 'Heavy siege catapult bombarding watchtowers, gates, and heightened walls.',
    factionId: 'red',
    transform: { x, z, rotationRadians: -Math.PI / 2 },
  }))

  const siegeArcherAt = (index: number, x: number, z: number) => createWorldEntityDefinition('archer', {
    id: `siege-red-archer-${index + 1}`,
    name: zh ? `攻城射手${index + 1}` : `Siege Archer ${index + 1}`,
    description: zh ? '与加高城墙及前哨蓝方弓手对射压制的红方射手。' : 'Red marksman suppressing heightened wall and tower archers.',
    factionId: 'red',
    transform: { x, z, rotationRadians: -Math.PI / 2 },
  })
  const frontArcherZ = [-28, -22, -18, -10, -6, -2, 2, 6, 10, 18, 22]
  const redArchers = [...frontArcherZ, -21, -17, -13, -9, -5, -1, 3, 7, 11, 15]
    .map((z, index) => siegeArcherAt(index, index < frontArcherZ.length ? 6.5 : 16, z))

  const reserveRankSize = 14
  const southernReservePositions: Array<[number, number]> = [[3.5, 25], [3.5, 28.5], [3.5, 31.5]]
  const redAssaultPositions: Array<[number, number]> = [
    [-5.5, -26], [-5.5, -22], [-5.5, -18], [-5.5, -14], [-5.5, -10], [-5.5, -6], [-5.5, -3], [-5.5, 0], [-5.5, 3], [-5.5, 6], [-5.5, 10], [-5.5, 13.5], [-5.5, 18], [-5.5, 22],
    [-2.5, -23], [-2.5, -19], [-2.5, -15], [-2.5, -11], [-2.5, -7], [-2.5, -4], [-2.5, -1], [-2.5, 2], [-2.5, 5], [-2.5, 9], [-2.5, 13], [-2.5, 17],
    [0.5, -20], [0.5, -16], [0.5, -12], [0.5, -8], [0.5, 8], [0.5, 12], [0.5, 16],
    ...[5.5, 8.5].flatMap((x, row) => Array.from({ length: reserveRankSize }, (_, slot): [number, number] => (
      row === 1 && slot < southernReservePositions.length
        ? southernReservePositions[slot]
        : [x, -21 + slot * 3.2 + row * 1.2]
    ))),
  ]
  // Interleave reserve archers with the last row so the assault can sustain
  // covering fire after the first wave enters the breaches.
  const rearArcherSlots = [3, 6, 10, 13]
  const redAssaultFormation = redAssaultPositions.map(([x, z], index) => {
    const reserveArcher = rearArcherSlots.indexOf(index - (redAssaultPositions.length - reserveRankSize))
    if (reserveArcher >= 0) return siegeArcherAt(redArchers.length + reserveArcher, x + 4, z)
    return createWorldEntityDefinition('knight', {
      id: `siege-red-knight-${index + 1}`,
      name: index === 0 ? (zh ? '攻城统帅·黑岩' : 'Warlord Blackrock') : (zh ? `攻城骑士${index + 1}` : `Siege Knight ${index + 1}`),
      description: zh ? '劈开拒马与木门、多线强攻加高城堡的红方重骑。' : 'Red assault knight hacking through barricades and heightened gates.',
      factionId: 'red',
      transform: { x: x + 4, z, rotationRadians: -Math.PI / 2 },
    })
  })
  const redMages = [-14, 14, -25, 21].map((z, index) => siegeMage('red', index, index < 2 ? 6.5 : 16, z))

  const frontPriestZ = [-18, -6, 6, 18, 26]
  const redPriests = [...frontPriestZ, -16, 0, 16].map((z, idx) => createWorldEntityDefinition('priest', {
    id: `siege-red-priest-${idx + 1}`,
    name: zh ? `红衣祭司${idx + 1}` : `Crimson Priest ${idx + 1}`,
    description: zh ? '随攻城军团推进的红方战地祭司。' : 'Red field priest supporting the siege army.',
    factionId: 'red',
    transform: { x: idx < frontPriestZ.length ? 5 : 19, z, rotationRadians: -Math.PI / 2 },
  }))

  const strikeStructure = ({ id }: { id: string }): WorldEntityCommand => ({ type: 'attack', target: { kind: 'structure', id } })
  const goTo = (type: 'move' | 'guard', x: number, z: number, engage = false): WorldEntityCommand => {
    const target = { kind: 'waypoint' as const, id: `point:${x},0,${z}` }
    return type === 'move' ? { type, target, ...(engage ? { engage } : {}) } : { type, target }
  }
  const [northGate, mainGate, southGate] = gateOpenings
  const [northOutpost, centralOutpost, southOutpost] = forwardOutposts
  const [northCurtain, southCurtain] = wallBreachSites
  const siegeTargets = [
    [northGate, northOutpost], [northCurtain, northOutpost], [mainGate, centralOutpost],
    [southCurtain], [southGate, southOutpost], [southOutpost, southCurtain],
  ]
  redCatapults.forEach((catapult, index) => {
    catapult.commandQueue = siegeTargets[index].map(strikeStructure)
  })
  // The flank batteries can counter the exposed red siege carts before they reach a gate.
  for (const [defender, attacker] of [[blueCatapults[0], redCatapults[0]], [blueCatapults.at(-1)!, redCatapults[4]]]) {
    defender.commandQueue = [{ type: 'attack', target: { kind: 'entity', id: attacker.id } }]
  }
  for (const knight of blueKnights) {
    knight.commandQueue = [goTo('guard', knight.transform.x, knight.transform.z)]
  }

  // Gate squads strike timber. Curtain squads take the route opened by their battery.
  for (const [index, knight] of redAssaultFormation.entries()) {
    if (knight.definitionId !== 'knight') continue
    const z = knight.transform.z
    const objective = z >= -20 && z <= -12 ? northCurtain
      : z >= 12 && z <= 20 ? southCurtain
      : z < -10 ? northGate : z > 10 ? southGate : mainGate
    const laneCenter = objective.z + objective.width / 2
    const gateLane = laneCenter + Math.max(-1, Math.min(1, (z - laneCenter) * .4))
    const barricade = barricades.find((item) => Math.abs(item.z + 2 - z) < 2)
    const attacksGate = objective !== northCurtain && objective !== southCurtain
    knight.commandQueue = [
      ...(barricade && index < 14 ? [strikeStructure(barricade)] : []),
      goTo('move', -14 - index % 4, laneCenter + (index % 5 - 2) * 1.5),
      ...(attacksGate ? [strikeStructure(objective)] : []),
      goTo('move', -21, gateLane),
      goTo('move', -27, gateLane, true),
      goTo('guard', -30 - (index % 3) * 2, laneCenter + (index % 5 - 2) * 1.9),
    ]
  }

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: false,
    randomSeed: 77123,
    entities: [
      ...blueForwardArchers,
      ...blueWallArchers,
      ...blueCitadelArchers,
      ...blueRearArchers,
      ...blueMidWallArchers,
      ...blueCourtyardArchers,
      ...blueKnights,
      ...bluePriests,
      ...blueCatapults,
      ...blueMages,
      ...redCatapults,
      ...redAssaultFormation,
      ...redArchers,
      ...redPriests,
      ...redMages,
    ],
  }

  return {
    id: 'scenario-castle-siege',
    title,
    category: zh ? '攻城场景' : 'Castle Siege',
    description: zh
      ? '200 人攻城战，红蓝各 100 人。红方分队强攻城门和墙段，第二梯队从营地跟进。蓝方前哨、城墙和庭院火力互相支援，内城预备队守住通道。'
      : 'A 200-unit siege with 100 per side. Red assault squads advance on the gates and curtains, with a second wave following from camp. Blue outposts, ramparts and courtyard archers support one another while the inner reserve holds the passage.',
    plan,
    world,
  }
}

const buildLongRoad = (locale: Locale): WorldScenarioAsset => {
  const market = expandEasternDistrict('market', buildPilgrimMarket(locale === 'zh-CN'))
  const refuge = expandWesternDistrict('refuge', buildJourneyWestRefuge(locale === 'zh-CN'))
  const canal = expandEasternDistrict('canal', buildCanalDistrict(locale === 'zh-CN', true))
  const scriptorium = expandEasternDistrict('scriptorium', buildScriptorium(locale === 'zh-CN'))
  const stoneMarket = expandWesternDistrict('stone', buildStoneMarket(locale === 'zh-CN'))
  const highPass = expandWesternDistrict('pass', buildHighPass(locale === 'zh-CN'))
  const courier = expandEasternDistrict('courierGarden', buildCourierGarden(locale === 'zh-CN'))
  const wetland = expandEasternDistrict('pilgrimageWetland', buildPilgrimageWetland(locale === 'zh-CN'))
  const sunset = expandWesternDistrict('sunset', buildSunsetGorge(locale === 'zh-CN'))
  const reedFerry = expandEasternDistrict('reedFerry', buildReedFerry(locale === 'zh-CN'))
  const terminus = expandWesternDistrict('terminus', buildTerminus(locale === 'zh-CN'))
  const cloud = expandWesternDistrict('cloud', buildCloudPost(locale === 'zh-CN'))
  const lanternForest = expandEasternDistrict('lanternForest', buildLanternForest(locale === 'zh-CN'))
  const asset = createJourneyWestLongRoadScenario(locale, {
    market: () => market, refuge: () => refuge, canal: () => canal,
    scriptorium: () => scriptorium, stoneMarket: () => stoneMarket, highPass: () => highPass, courierGarden: () => courier, pilgrimageWetland: () => wetland, sunsetGorge: () => sunset, reedFerry: () => reedFerry, cloudPost: () => cloud, lanternForest: () => lanternForest, terminus: () => terminus,
  })
  installTemplePrecinct(asset.plan, locale === 'zh-CN')
  mountMeruAscent(asset.plan, locale === 'zh-CN')
  mountBlackPineGlade(asset.plan, locale === 'zh-CN')
  // The crossroads also leads to the shrine. Only the southern glade is
  // the Long Road ambush, so walking west does not pick the rescue branch.
  const ambushArea = asset.scenario?.areas?.find(area => area.id === 'xy-area-black-pine')
  if (ambushArea) ambushArea.shape = { kind: 'box', minX: 20, maxX: 25, minZ: 10, maxZ: 15 }
  // The high-street story waypoints
  // must be in authoring space so import can remap them with the cast.
  const story = buildJourneyWestMarketStory(locale, placedTravelDistrict('market', market).anchors)
  const canalStory = buildJourneyWestCanalStory(locale, placedTravelDistrict('canal', canal).anchors)
  const printStory = buildJourneyWestScriptoriumStory(locale, placedTravelDistrict('scriptorium', scriptorium).anchors)
  const stoneStory = buildJourneyWestStoneMarketStory(locale, placedTravelDistrict('stoneMarket', stoneMarket).anchors)
  const stoneApproach = stoneStory.areas?.find(a => a.id === 'xy-stone-story-approach')?.shape
  if (stoneApproach?.kind === 'box') stoneApproach.maxX = travelApproach('stoneMarket')[1].x + 2
  const pass = placedTravelDistrict('highPass', highPass)
  const gorge = placedTravelDistrict('sunsetGorge', sunset)
  const finalCourt = placedTravelDistrict('terminus', terminus)
  const passStory = buildJourneyWestHighPassStory(locale, pass)
  passStory.areas = [...(passStory.areas ?? []), ...buildJourneyWestTrailGuideAreas(locale, {
    highPass: pass, sunsetGorge: gorge, cloudPost: placedTravelDistrict('cloudPost', cloud), terminus: finalCourt,
  }, [
    travelApproach('highPass')[0],
    { ...travelApproach('highPass')[3], nameZh: '高岭驿道东口', nameEn: 'High Pass east entrance' },
    travelApproach('sunsetGorge')[3], travelApproach('terminus')[3],
  ])]
  const courierStory = buildJourneyWestCourierGardenStory(locale, placedTravelDistrict('courierGarden', courier).anchors)
  const wetlandStory = buildJourneyWestWetlandStory(locale, placedTravelDistrict('pilgrimageWetland', wetland).anchors)
  const sunsetStory = buildJourneyWestSunsetGorgeStory(locale, gorge.anchors)
  const ferryStory = buildJourneyWestReedFerryStory(locale, placedTravelDistrict('reedFerry', reedFerry).anchors)
  const epilogue = buildJourneyWestRefugeStory(locale, placedTravelDistrict('refuge', refuge).anchors)
  const finale = buildJourneyWestTerminusStory(locale, finalCourt)
  extendMoyunVault(asset.plan, locale === 'zh-CN')
  for (const actor of asset.world.entities) if (actor.kind === 'actor') actor.autonomy = { ...actor.autonomy, raisedRoadRoutes: true }
  const pilgrim = asset.world.entities.find(e => e.id === 'xy-wukong')
  if (pilgrim) pilgrim.autonomy = { ...pilgrim.autonomy, longPlayerRoutes: true }
  expandLongRoadCore(asset.plan)
  deepenLongRoadMountains(asset.plan)
  spaceLongRoadCore(asset, [market,refuge,canal,scriptorium,stoneMarket,highPass,courier,wetland,sunset,reedFerry,cloud,lanternForest,terminus], locale === 'zh-CN')
  routeCaptiveRescue(asset, locale === 'zh-CN')
  mountTravelIntervals(asset.plan, {market,refuge,canal,scriptorium,stoneMarket,highPass,courierGarden:courier,pilgrimageWetland:wetland,sunsetGorge:sunset,reedFerry,cloudPost:cloud,lanternForest,terminus}, locale === 'zh-CN')
  return { ...asset, additionalScenarios: [...(asset.additionalScenarios ?? []), story, canalStory, printStory, courierStory, wetlandStory, ferryStory, epilogue, stoneStory, passStory, sunsetStory, finale] }
}

// A direct preview only needs its own plan. Building the whole catalog also
// constructs all other districts, two armies and every story graph.
const scenarioFactories = new Map<string, (locale: Locale) => WorldScenarioAsset>([
  ['scenario-border-tavern', createBorderTavernScenario],
  [LONG_ROAD_ID, buildLongRoad],
  ['scenario-arthur-holy-grail', createArthurScenario],
  ['scenario-odyssey-nostos', createOdysseyScenario],
  ['scenario-harry-potter-philosophers-stone', createHarryPotterScenario],
  ['scenario-siege-team-battle', createSiegeTeamBattleScenario],
  ['scenario-castle-siege', createCastleSiegeScenario],
])

const defaultScenarioId = (id: string) => id === LEGACY_JOURNEY_WEST_ID ? LONG_ROAD_ID : id

export const hasDefaultWorldScenario = (id?: string | null) =>
  Boolean(id && scenarioFactories.has(defaultScenarioId(id)))

/** Only factory-owned templates are arranged here, never deserialized user projects. */
function arrangeBuiltIn(asset: WorldScenarioAsset) {
  const lines = [...(asset.scenario ? [asset.scenario] : []), ...(asset.additionalScenarios ?? [])]
  const links = extractCrossScenarioLinks(lines, false)
  const arrange = (line: typeof lines[number]) => {
    const anchors = crossAnchorsForLine(links, line.id)
    if (line.groups?.length || !compactActionChains(line.graph, anchors).length) return line
    return { ...line, graph: moveGraphNodes(line.graph, layoutScenarioGraph(line.graph, anchors)) }
  }
  return { ...asset, ...(asset.scenario && { scenario: arrange(asset.scenario) }),
    ...(asset.additionalScenarios && { additionalScenarios: asset.additionalScenarios.map(arrange) }) }
}

export const createDefaultWorldScenario = (locale: Locale, id?: string | null) => {
  const asset = id ? scenarioFactories.get(defaultScenarioId(id))?.(locale) : undefined
  return asset && arrangeBuiltIn(asset)
}

export const createDefaultWorldScenarios = (locale: Locale): WorldScenarioAsset[] =>
  Array.from(scenarioFactories.values(), create => arrangeBuiltIn(create(locale)))
