import { generateBuildPlan } from '../lib/localGenerator'
import { createSingleBrickSteps, makeBrick } from '../lib/planUtils'
import { createEmptyWorldState, createWorldEntity } from '../lib/worldEntity'
import type { Locale } from '../lib/i18n'
import type { WorldRelationship, WorldScenarioAction, WorldState } from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { worldEntityDefinitionById } from './worldEntityDefinitions'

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
  const house = generateBuildPlan({ prompt: zh ? '一个小房子' : 'a small house' })
  const courtyard = [
    makeBrick('plate-4x6', 'green', 8, 0, 0),
    makeBrick('brick-1x1', 'brown', 9, 0.4, 1),
    makeBrick('brick-1x1', 'brown', 12, 0.4, 1),
    makeBrick('plate-2x4', 'tan', 9, 1.6, 1),
    makeBrick('brick-1x4', 'brown', 9, 0.4, 3),
    makeBrick('tile-1x2', 'tan', 9, 1.6, 3, 1),
    makeBrick('tile-1x2', 'tan', 11, 1.6, 3, 1),
    makeBrick('brick-1x1', 'brown', 13, 0.4, 0),
    makeBrick('round-1x1-plate', 'yellow', 13, 1.6, 0),
  ]
  const quarryEntrance = [
    makeBrick('plate-4x6', 'gray', 17, 0, 5),
    makeBrick('slope-2x2', 'gray', 17, 0.4, 5, 1),
    makeBrick('slope-2x2', 'gray', 19, 0.4, 5, 3),
    makeBrick('brick-1x1', 'black', 17, 0.4, 8),
    makeBrick('brick-1x1', 'black', 20, 0.4, 8),
    makeBrick('tile-1x2', 'black', 18, 0.4, 8, 1),
    makeBrick('brick-1x4', 'gray', 17, 1.6, 8),
    makeBrick('tile-1x2', 'gray', 18, 2.8, 8),
    makeBrick('round-1x1-plate', 'yellow', 20, 2.8, 8),
  ]
  const blackrockOutpostSource = generateBuildPlan({
    prompt: zh ? '一座废弃的灰色小房子' : 'an abandoned small gray house',
  })
  const blackrockOutpost = blackrockOutpostSource.bricks.map((brick) => ({
    ...brick,
    color: brick.color === 'red'
      ? 'black' as const
      : brick.color === 'tan'
        ? 'gray' as const
        : brick.color,
    pose: {
      ...brick.pose,
      xStud: brick.pose.xStud + 2,
      zStud: brick.pose.zStud + 8,
    },
  }))
  const tavernStructureId = 'scenario-border-tavern-structure'
  const courtyardStructureId = 'scenario-border-tavern-courtyard'
  const quarryEntranceStructureId = 'scenario-border-tavern-quarry-entrance'
  const blackrockOutpostStructureId = 'scenario-border-tavern-blackrock-outpost'
  const defendStageId = 'scenario-border-tavern-defend'
  const path = [
    makeBrick('tile-1x2', 'tan', 14, 0, 2),
    makeBrick('tile-1x2', 'tan', 15, 0, 3),
    makeBrick('tile-1x2', 'gray', 16, 0, 4),
  ]
  const bricks = [...house.bricks, ...courtyard, ...path, ...quarryEntrance, ...blackrockOutpost]
  const plan = {
    ...house,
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
        brickIds: house.bricks.map((brick) => brick.id),
      },
      {
        id: courtyardStructureId,
        name: zh ? '酒馆马厩与庭院' : 'Tavern Stable and Yard',
        description: zh ? '酒馆东侧的马厩、长桌与路灯，是角色集结和交谈的开放区域。' : 'The stable, long table, and lantern yard east of the tavern where characters gather.',
        brickIds: courtyard.map((brick) => brick.id),
      },
      {
        id: quarryEntranceStructureId,
        name: zh ? '旧采石场密门' : 'Old Quarry Hidden Door',
        description: zh ? '被碎石伪装的地下入口；调查断箭后才会显露，通往扣押商队的旧采石场。' : 'A rubble-disguised underground entrance revealed by investigating the broken arrow.',
        brickIds: quarryEntrance.map((brick) => brick.id),
      },
      {
        id: blackrockOutpostStructureId,
        name: zh ? '黑岩废弃前哨' : 'Abandoned Blackrock Outpost',
        description: zh ? '藏在酒馆后方林线、实际仍存放补给和军用箭矢的隐蔽前哨，在使者暴露身份后出现。' : 'A concealed outpost behind the tavern tree line, still holding supplies and military arrows until the envoy is exposed.',
        brickIds: blackrockOutpost.map((brick) => brick.id),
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
  const startFight: WorldScenarioAction[] = [
    { type: 'set-faction', entityId: stranger.id, factionId: 'red' },
    { type: 'issue-command', entityId: stranger.id, command: { type: 'attack', target: { kind: 'entity', id: knight.id } } },
  ]
  stranger.health = 180
  stranger.maxHealth = 180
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
  innkeeper.commandQueue = [{ type: 'wander', seed: 31 }]
  archer.commandQueue = [{ type: 'follow', target: { kind: 'entity', id: knight.id } }]
  stranger.commandQueue = [{ type: 'wander', seed: 73 }]

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 42731,
    entities: [innkeeper, knight, archer, stranger],
    hiddenTargets: [
      { kind: 'structure', id: quarryEntranceStructureId },
      { kind: 'structure', id: blackrockOutpostStructureId },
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

  return {
    id: 'scenario-border-tavern',
    title: plan.title,
    category: zh ? '剧情场景' : 'Story Scene',
    description: zh
      ? '包含灰鸦酒馆、4 名具名角色、两处随剧情显现的隐藏建筑、阵营关系与开场章节。可用“显影”提前编辑隐藏要素。'
      : 'Includes the Gray Raven Tavern, four named characters, two story-revealed hidden buildings, faction relationships, and an opening chapter. Reveal mode keeps hidden elements editable.',
    plan,
    world,
    scenario: {
      id: 'scenario-border-tavern-runtime',
      assetId: 'scenario-border-tavern',
      title: zh ? '没有归来的商队' : 'The Caravan That Never Returned',
      description: zh
        ? '由罗兰调查北路的断箭线索，揭开黑岩使者的真实目的，并守住灰鸦酒馆。'
        : 'Guide Roland through the broken-arrow clue, expose the Blackrock Envoy, and defend the Gray Raven Tavern.',
      processedEventIds: [],
      priority: 100,
      mutexGroup: 'gray-raven-story',
      authoringVersion: 7,
      stages: [
        {
          id: 'scenario-border-tavern-investigate',
          title: zh ? '询问北路斥候' : 'Question the Northern Scout',
          description: zh
            ? '让罗兰与艾琳交谈。对话结束后，断箭指向的旧采石场密门会显现。'
            : 'Have Roland talk with Eileen. When the dialogue ends, the hidden quarry door indicated by the arrow will be revealed.',
          status: 'active',
          trigger: { eventType: 'interaction', actorId: knight.id, targetId: archer.id },
          dialogue: [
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
          ],
          actions: [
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
                ? '艾琳摊开断箭：黑岩纹章旁还有新鲜的灰白石粉，只可能来自酒馆东侧的旧采石场。循着石粉，众人在乱石间找到了伪装的密门。'
                : 'Eileen lays out the broken arrow. Fresh pale dust clings beside the Blackrock crest. Following it, the group finds a disguised door among the quarry rubble.',
              characterIds: [knight.id, archer.id, stranger.id],
            },
            { type: 'set-visibility', target: { kind: 'structure', id: quarryEntranceStructureId }, visible: true },
          ],
        },
        {
          id: 'scenario-border-tavern-search-quarry',
          title: zh ? '前往采石场查证' : 'Search the quarry entrance',
          description: zh ? '沿庭院外的小路去密门，查看商队留下的痕迹。' : 'Take the path beyond the yard and look for traces of the caravan.',
          status: 'locked',
          trigger: { eventType: 'command-complete', commandType: 'move', actorId: knight.id, targetId: quarryEntranceStructureId },
          actions: [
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
          ],
        },
        {
          id: 'scenario-border-tavern-confront',
          title: zh ? '对质黑岩使者' : 'Confront the Blackrock Envoy',
          description: zh
            ? '拿商队货封与使者对质，查清前哨的位置。'
            : 'Confront the envoy with the caravan seal and uncover the outpost.',
          status: 'locked',
          trigger: { eventType: 'interaction', actorId: knight.id, targetId: stranger.id },
          dialogue: [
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
              text: zh ? '既然你们已经知道，那就都别想活着离开。' : 'Since you already know, none of you will leave here alive.',
            },
          ],
          actions: [
            {
              type: 'add-story',
              title: zh ? '第 3 章 · 酒杯落地' : 'Chapter 3 · The Fallen Cup',
              body: zh
                ? '黑岩使者摔碎酒杯，拔剑承认商队被扣作诱饵。林线里的黑岩前哨亮起暗红信号。玛拉指向庭院：那边有空地，可以拉开距离。'
                : 'The envoy shatters his cup, draws steel, and admits the caravan was taken as bait. A red signal appears at the outpost. Mara points to the open yard, where there is room to move.',
              characterIds: [innkeeper.id, knight.id, archer.id, stranger.id],
            },
            { type: 'set-visibility', target: { kind: 'structure', id: blackrockOutpostStructureId }, visible: true },
          ],
        },
        {
          id: 'scenario-border-tavern-stand-off',
          title: zh ? '原地迎战' : 'Fight here',
          description: zh ? '在这里迎战，或先退到庭院拉开距离。' : 'Fight here or fall back to the yard for more room.',
          status: 'locked',
          trigger: { eventType: 'command-issued', commandType: 'attack', actorId: knight.id, targetId: stranger.id },
          actions: startFight,
          branches: [{
            id: 'gray-raven-fall-back',
            title: zh ? '退到庭院' : 'Fall back to the yard',
            nextStageId: defendStageId,
            trigger: { eventType: 'command-complete', commandType: 'move', actorId: knight.id, targetId: courtyardStructureId },
            actions: [
              {
                type: 'add-story',
                title: zh ? '庭院 · 拉开距离' : 'The yard · Room to move',
                body: zh ? '罗兰退到庭院，黑岩使者提剑追来。桌边的空地让双方拉开了距离。' : 'Roland falls back to the yard, and the envoy gives chase. The open ground puts some distance between them.',
                characterIds: [knight.id, stranger.id],
              },
              ...startFight,
            ],
          }],
        },
        {
          id: defendStageId,
          title: zh ? '守住灰鸦酒馆' : 'Defend the Gray Raven Tavern',
          description: zh
            ? '击败黑岩使者。罗兰可直接攻击；若此前邀请艾琳入队，她会以弓箭支援，玛拉则负责救治。'
            : 'Defeat the Blackrock Envoy. Roland can attack directly; if Eileen joined earlier, she provides ranged support while Mara heals.',
          status: 'locked',
          trigger: { eventType: 'defeated', targetId: stranger.id },
          branches: [{
            id: 'gray-raven-retreat',
            title: zh ? '罗兰倒下 · 停战撤退' : 'Roland Falls · Retreat',
            trigger: { eventType: 'defeated', targetId: knight.id },
            actions: [
              { type: 'set-faction', entityId: stranger.id, factionId: 'neutral' },
              { type: 'issue-command', entityId: stranger.id, command: { type: 'wander' } },
              {
                type: 'add-story',
                title: zh ? '败局 · 灰鸦暂熄' : 'Defeat · The Gray Raven Dims',
                body: zh
                  ? '罗兰倒下后，玛拉举起白布换来短暂停战。黑岩使者带伤撤退，酒馆保住了性命，却失去了追查商队的最佳时机。'
                  : 'When Roland falls, Mara raises a white cloth and wins a brief truce. The wounded envoy retreats; the tavern survives, but the best chance to find the caravan is lost.',
                characterIds: [knight.id, archer.id, stranger.id],
              },
              {
                type: 'set-visibility',
                target: { kind: 'entity', id: stranger.id },
                visible: false,
                delaySeconds: 2.5,
              },
            ],
          }],
          actions: [{
            type: 'add-story',
            title: zh ? '第 4 章 · 黎明前的灰鸦' : 'Chapter 4 · The Gray Raven Before Dawn',
            body: zh
              ? '黑岩使者倒下后，远处终于响起巡逻队的号角。商队仍有生还者，而酒馆保存下来的断箭、石粉和口供，将指向更深处的黑岩堡垒。'
              : 'As the envoy falls, the patrol horn finally sounds in the distance. Some caravan members still live, and the arrow, quarry dust, and confession now point toward the deeper Blackrock stronghold.',
            characterIds: [innkeeper.id, knight.id, archer.id, stranger.id],
          }],
        },
      ],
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
      authoringVersion: 4,
      stages: [{
        id: 'scenario-border-tavern-recruit-eileen',
        title: zh ? '邀请艾琳同行' : 'Invite Eileen to Join',
        description: zh
          ? '一起查明断箭上的线索后，再邀请艾琳同行。'
          : 'Invite Eileen after investigating the broken arrow together.',
        status: 'active',
        trigger: {
          eventType: 'interaction',
          actorId: knight.id,
          targetId: archer.id,
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'clue', entityId: knight.id, clueId: 'gray-raven-broken-arrow' },
              { type: 'entity-alive', entityId: knight.id, alive: true },
              { type: 'entity-alive', entityId: archer.id, alive: true },
            ],
          },
        },
        dialogue: [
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
        ],
        actions: [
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
        ],
        nextStageId: null,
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

  // Blue fortress crenellated wall (west) — every base course grounded at y = 0 (zero floating bricks)
  const blueFortress = [
    // North wall wing (x: -10..-8, z: -8..0)
    makeBrick('brick-2x4', 'gray', -10, 0, -8, 1),
    makeBrick('brick-2x4', 'gray', -10, 1.2, -8, 1),
    makeBrick('brick-2x4', 'gray', -10, 2.4, -8, 1),
    makeBrick('brick-2x2', 'blue', -10, 3.6, -8),
    makeBrick('slope-2x2', 'blue', -10, 4.8, -8),
    makeBrick('brick-2x2', 'blue', -10, 3.6, -6),
    makeBrick('brick-2x4', 'gray', -10, 0, -4, 1),
    makeBrick('brick-2x4', 'gray', -10, 1.2, -4, 1),
    makeBrick('tile-1x2', 'blue', -10, 2.4, -3, 1),
    // South wall wing (x: -10..-8, z: 2..10)
    makeBrick('brick-2x4', 'gray', -10, 0, 2, 1),
    makeBrick('brick-2x4', 'gray', -10, 1.2, 2, 1),
    makeBrick('tile-1x2', 'blue', -10, 2.4, 3, 1),
    makeBrick('brick-2x4', 'gray', -10, 0, 6, 1),
    makeBrick('brick-2x4', 'gray', -10, 1.2, 6, 1),
    makeBrick('brick-2x4', 'gray', -10, 2.4, 6, 1),
    makeBrick('brick-2x2', 'blue', -10, 3.6, 6),
    makeBrick('slope-2x2', 'blue', -10, 4.8, 6),
    // Blue banner lamps grounded at y = 0
    makeBrick('brick-1x1', 'blue', -12, 0, -2),
    makeBrick('brick-1x1', 'blue', -12, 1.2, -2),
    makeBrick('round-1x1-plate', 'yellow', -12, 2.4, -2),
    makeBrick('brick-1x1', 'blue', -12, 0, 2),
    makeBrick('brick-1x1', 'blue', -12, 1.2, 2),
    makeBrick('round-1x1-plate', 'yellow', -12, 2.4, 2),
  ]

  // Central destructible ruined cover barricades (grounded at y = 0)
  const centerCover = [
    makeBrick('plate-4x6', 'tan', -2, 0, -7),
    makeBrick('brick-2x4', 'gray', -1, 0.4, -6),
    makeBrick('brick-2x4', 'gray', -1, 1.6, -6),
    makeBrick('slope-2x2', 'gray', -1, 2.8, -6),
    makeBrick('plate-4x6', 'tan', -2, 0, 3),
    makeBrick('brick-2x4', 'gray', -1, 0.4, 4),
    makeBrick('brick-2x4', 'gray', -1, 1.6, 4),
    makeBrick('slope-2x2', 'gray', 1, 2.8, 4),
  ]

  // Red siege barricades & crimson watchtowers (east) — every base course grounded at y = 0
  const redSiegeCamp = [
    makeBrick('brick-2x4', 'black', 9, 0, -8, 1),
    makeBrick('brick-2x4', 'black', 9, 1.2, -8, 1),
    makeBrick('brick-2x4', 'red', 9, 2.4, -8, 1),
    makeBrick('brick-2x2', 'red', 9, 3.6, -8),
    makeBrick('slope-2x2', 'red', 9, 4.8, -8, 2),
    makeBrick('brick-2x4', 'black', 9, 0, -4, 1),
    makeBrick('brick-2x4', 'black', 9, 1.2, -4, 1),
    makeBrick('brick-2x4', 'black', 9, 0, 2, 1),
    makeBrick('brick-2x4', 'black', 9, 1.2, 2, 1),
    makeBrick('brick-2x4', 'black', 9, 0, 6, 1),
    makeBrick('brick-2x4', 'black', 9, 1.2, 6, 1),
    makeBrick('brick-2x4', 'red', 9, 2.4, 6, 1),
    makeBrick('brick-2x2', 'red', 9, 3.6, 6),
    makeBrick('slope-2x2', 'red', 9, 4.8, 6, 2),
    makeBrick('brick-1x1', 'red', 12, 0, -2),
    makeBrick('brick-1x1', 'red', 12, 1.2, -2),
    makeBrick('round-1x1-plate', 'orange', 12, 2.4, -2),
    makeBrick('brick-1x1', 'red', 12, 0, 2),
    makeBrick('brick-1x1', 'red', 12, 1.2, 2),
    makeBrick('round-1x1-plate', 'orange', 12, 2.4, 2),
  ]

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
  const prompt = zh ? '大型城堡攻防战：80 人史诗攻城与多层可破坏要塞' : 'Epic 80-Unit Grand Castle Siege with Multi-Layer Destructible Fortress'

  const castleWall: ReturnType<typeof makeBrick>[] = []
  // 1. Massive 64-stud-wide, 4-stud-thick main curtain wall (x: -26..-22, z: -32..32), 5 courses tall (y = 0..6.0)
  //    Leaves 3 destructible timber breach points: Main Gate (z: -4..4), North Sally Port (z: -20..-16), South Sally Port (z: 16..20)
  for (const zStart of [-32, -28, -24, -16, -12, -8, 4, 8, 12, 20, 24, 28]) {
    for (let layer = 0; layer < 5; layer += 1) {
      const y = layer * 1.2
      castleWall.push(makeBrick('brick-2x4', 'gray', -26, y, zStart, 1))
      castleWall.push(makeBrick('brick-2x4', 'gray', -24, y, zStart, 1))
    }
    // Front battlements along outer edge x = -23..-22 at y = 6.0 (leaving x = -26..-23 clear for archers)
    castleWall.push(makeBrick('brick-1x2', 'blue', -23, 6.0, zStart, 1))
    castleWall.push(makeBrick('brick-1x2', 'gray', -23, 6.0, zStart + 2, 1))
  }

  // 2. Twin Gatehouse Barbican Turrets flanking the main gate (x: -22..-20, z: -8..-4 and z: 4..8), 6 courses tall (y = 0..7.2)
  for (const zBarbican of [-8, 4]) {
    for (let layer = 0; layer < 6; layer += 1) {
      castleWall.push(makeBrick('brick-2x4', 'gray', -22, layer * 1.2, zBarbican, 1))
    }
    castleWall.push(makeBrick('brick-2x2', 'blue', -22, 7.2, zBarbican))
    castleWall.push(makeBrick('brick-2x2', 'blue', -22, 7.2, zBarbican + 2))
    castleWall.push(makeBrick('round-1x1-plate', 'yellow', -22, 8.4, zBarbican + 1))
  }

  // 3. Towering North & South Corner Bastion Towers (x: -28..-22, z: -36..-32 and z: 32..36), 7 courses tall (y = 0..8.4)
  for (const zTower of [-36, 32]) {
    for (let layer = 0; layer < 7; layer += 1) {
      const y = layer * 1.2
      castleWall.push(makeBrick('brick-2x4', 'gray', -28, y, zTower, 1))
      castleWall.push(makeBrick('brick-2x4', 'gray', -26, y, zTower, 1))
      castleWall.push(makeBrick('brick-2x4', 'gray', -24, y, zTower, 1))
    }
    castleWall.push(makeBrick('brick-2x2', 'blue', -28, 8.4, zTower))
    castleWall.push(makeBrick('brick-2x2', 'blue', -24, 8.4, zTower))
    castleWall.push(makeBrick('brick-2x2', 'blue', -28, 8.4, zTower + 2))
    castleWall.push(makeBrick('brick-2x2', 'blue', -24, 8.4, zTower + 2))
    castleWall.push(makeBrick('round-1x1-plate', 'yellow', -24, 9.6, zTower + 2))
  }

  // 4. Side Courtyard Curtain Wings (z: -34..-32 and z: 32..34, x: -40..-28), 4 courses tall (y = 0..4.8)
  for (const zWing of [-34, 32]) {
    for (const xWing of [-40, -36, -32]) {
      for (let layer = 0; layer < 4; layer += 1) {
        castleWall.push(makeBrick('brick-2x4', 'gray', xWing, layer * 1.2, zWing))
      }
      castleWall.push(makeBrick('brick-2x2', 'blue', xWing + 1, 4.8, zWing))
    }
  }

  // 5. Inner Citadel Keep Parapet (x: -44..-40, z: -16..-4 and z: 4..16), 5 courses tall (y = 0..6.0) for 4 inner archers
  for (const zKeep of [-16, -12, -8, 4, 8, 12]) {
    for (let layer = 0; layer < 5; layer += 1) {
      const y = layer * 1.2
      castleWall.push(makeBrick('brick-2x4', 'gray', -44, y, zKeep, 1))
      castleWall.push(makeBrick('brick-2x4', 'gray', -42, y, zKeep, 1))
    }
    castleWall.push(makeBrick('brick-1x2', 'blue', -41, 6.0, zKeep + 1, 1))
  }

  // 6. Destructible Courtyard Stone Pillars (crumble during inner courtyard clashes)
  for (const zPillar of [-16, -8, 8, 16]) {
    for (let layer = 0; layer < 4; layer += 1) {
      castleWall.push(makeBrick('brick-2x2', 'gray', -34, layer * 1.2, zPillar))
    }
    castleWall.push(makeBrick('brick-2x2', 'blue', -34, 4.8, zPillar))
  }

  // 7. Destructible Central Main Gate (z: -4..4) + North/South Timber Sally Ports (z: -20..-16, z: 16..20)
  const castleGate: ReturnType<typeof makeBrick>[] = []
  for (const zGate of [-4, 0]) {
    for (let layer = 0; layer < 4; layer += 1) {
      castleGate.push(makeBrick('brick-2x4', layer % 2 === 1 ? 'black' : 'brown', -24, layer * 1.2, zGate, 1))
    }
    castleGate.push(makeBrick('brick-2x4', 'gray', -24, 4.8, zGate, 1))
    castleGate.push(makeBrick('brick-1x2', 'blue', -23, 6.0, zGate + 1, 1))
  }
  const sallyPorts: ReturnType<typeof makeBrick>[] = []
  for (const zPort of [-20, 16]) {
    for (let layer = 0; layer < 4; layer += 1) {
      sallyPorts.push(makeBrick('brick-2x4', layer % 2 === 1 ? 'black' : 'brown', -24, layer * 1.2, zPort, 1))
    }
    sallyPorts.push(makeBrick('brick-2x4', 'gray', -24, 4.8, zPort, 1))
    sallyPorts.push(makeBrick('brick-1x2', 'blue', -23, 6.0, zPort + 1, 1))
  }

  // 8. Destructible Outer Forward Watchtowers (2 towers at x: -12..-8, z: -18 and z: +14, y = 0..4.8) & Timber Barricades
  const forwardOutposts: ReturnType<typeof makeBrick>[] = []
  for (const zTower of [-18, 14]) {
    for (let layer = 0; layer < 4; layer += 1) {
      const y = layer * 1.2
      const color = layer === 0 ? 'gray' : 'brown'
      forwardOutposts.push(makeBrick('brick-2x4', color, -12, y, zTower, 1))
      forwardOutposts.push(makeBrick('brick-2x4', color, -10, y, zTower, 1))
    }
    forwardOutposts.push(makeBrick('brick-1x2', 'blue', -9, 4.8, zTower, 1))
    forwardOutposts.push(makeBrick('brick-1x2', 'blue', -9, 4.8, zTower + 2, 1))
  }
  // Midfield timber barricades that Red vanguard knights hack straight through
  for (const zBarricade of [-9, -2, 5]) {
    forwardOutposts.push(makeBrick('brick-2x4', 'brown', -11, 0, zBarricade, 1))
    forwardOutposts.push(makeBrick('brick-2x4', 'black', -11, 1.2, zBarricade, 1))
  }

  // 9. Red Siege Camp Mantlets & Flaming Braziers on outer flanks (leaving wide open highways for 7 catapults)
  const battlefieldCover: ReturnType<typeof makeBrick>[] = [
    makeBrick('brick-2x4', 'black', 10, 0, -32, 1),
    makeBrick('brick-2x4', 'red', 10, 1.2, -32, 1),
    makeBrick('brick-2x2', 'red', 10, 2.4, -31),
    makeBrick('brick-2x4', 'black', 10, 0, 28, 1),
    makeBrick('brick-2x4', 'red', 10, 1.2, 28, 1),
    makeBrick('brick-2x2', 'red', 10, 2.4, 29),
    makeBrick('brick-1x1', 'red', 14, 0, -30),
    makeBrick('brick-1x1', 'red', 14, 1.2, -30),
    makeBrick('round-1x1-plate', 'orange', 14, 2.4, -30),
    makeBrick('brick-1x1', 'red', 14, 0, 30),
    makeBrick('brick-1x1', 'red', 14, 1.2, 30),
    makeBrick('round-1x1-plate', 'orange', 14, 2.4, 30),
  ]

  const bricks = [...castleWall, ...castleGate, ...sallyPorts, ...forwardOutposts, ...battlefieldCover]
  const plan = {
    id: 'scenario-castle-siege-plan',
    title: zh ? '大型城堡攻防战 (80人)' : 'Grand Castle Siege (80 Units)',
    prompt,
    source: 'template-local' as const,
    bricks,
    steps: createSingleBrickSteps(bricks),
    structures: [
      {
        id: 'scenario-castle-siege-gate',
        name: zh ? '城堡主门' : 'Castle Main Gate',
        description: zh ? '木铁加固的城堡主门，可被投石车与重骑直接攻破。' : 'Reinforced timber-and-iron main gate that catapults and vanguard knights can breach.',
        brickIds: castleGate.map((b) => b.id),
      },
      {
        id: 'scenario-castle-siege-sally-ports',
        name: zh ? '南北侧门' : 'North & South Sally Ports',
        description: zh ? '城墙南北两翼的木质侧门，攻破后可多线包抄内城。' : 'Timber flank gates that open multi-front breaches into the courtyard.',
        brickIds: sallyPorts.map((b) => b.id),
      },
      {
        id: 'scenario-castle-siege-outposts',
        name: zh ? '前哨木塔与拒马' : 'Forward Watchtowers & Barricades',
        description: zh ? '城外两座驻有弓手的前哨箭塔与木质拒马，可被炸塌拆毁。' : 'Two forward timber watchtowers manned by archers plus destructible barricades.',
        brickIds: forwardOutposts.map((b) => b.id),
      },
      {
        id: 'scenario-castle-siege-walls',
        name: zh ? '内外城墙与堡垒' : 'Outer & Inner Fortress Walls',
        description: zh ? '64 颗粒宽主城墙与内城高台，被炸塌后上方弓箭手会坠落。' : '64-stud outer curtain wall and inner citadel parapet; collapsing bricks drop defenders.',
        brickIds: castleWall.map((b) => b.id),
      },
      {
        id: 'scenario-castle-siege-field',
        name: zh ? '红方攻城营地' : 'Red Siege Camp',
        description: zh ? '红方攻城阵地掩体与烽火台。' : 'Red siege camp palisades and braziers.',
        brickIds: battlefieldCover.map((b) => b.id),
      },
    ],
  }

  // Blue Defenders (守城方 36 人):
  // 4 Forward Tower Archers (y=4.8), 12 Main Wall Archers (y=6.0), 4 Inner Citadel Archers (y=6.0),
  // 10 Knights, 3 Priests, 3 Keep Catapults
  const forwardTowerArcherCoords: Array<[number, number]> = [
    [-11.1, -17], [-11.1, -15], [-11.1, 15], [-11.1, 17],
  ]
  const blueForwardArchers = forwardTowerArcherCoords.map(([x, z], idx) => createWorldEntityDefinition('archer', {
    id: `siege-blue-tower-archer-${idx + 1}`,
    name: zh ? `前哨弓手${idx + 1}` : `Outpost Archer ${idx + 1}`,
    description: zh ? '驻守城外木质前哨箭塔的蓝方弓箭手，箭塔被炸塌后会坠落。' : 'Blue archer atop a destructible forward watchtower.',
    factionId: 'blue',
    transform: { x, y: 4.8, z, rotationRadians: Math.PI / 2 },
  }))

  const wallArcherZs = [-30, -26, -22, -14, -10, -6, 6, 10, 14, 22, 26, 30]
  const blueWallArchers = wallArcherZs.map((z, idx) => createWorldEntityDefinition('archer', {
    id: `siege-blue-wall-archer-${idx + 1}`,
    name: zh ? `城墙弓手${idx + 1}` : `Wall Archer ${idx + 1}`,
    description: zh ? '驻守 6 格高主城墙城垛的蓝方弓箭手。' : 'Blue archer holding the 6-stud main castle battlement.',
    factionId: 'blue',
    transform: { x: -25.1, y: 6.0, z, rotationRadians: Math.PI / 2 },
  }))

  const citadelArcherZs = [-14, -9, 9, 14]
  const blueCitadelArchers = citadelArcherZs.map((z, idx) => createWorldEntityDefinition('archer', {
    id: `siege-blue-citadel-archer-${idx + 1}`,
    name: zh ? `内城弓手${idx + 1}` : `Citadel Archer ${idx + 1}`,
    description: zh ? '驻守内城高台俯瞰中庭的蓝方精锐弓手。' : 'Blue archer overlooking the courtyard from the inner citadel.',
    factionId: 'blue',
    transform: { x: -43.1, y: 6.0, z, rotationRadians: Math.PI / 2 },
  }))

  const blueKnightCoords: Array<[number, number]> = [
    [-29, -18], [-29, -6], [-29, -3], [-29, 0], [-29, 3], [-29, 6], [-29, 18],
    [-32, -4], [-32, 0], [-32, 4],
  ]
  const blueKnights = blueKnightCoords.map(([x, z], idx) => createWorldEntityDefinition('knight', {
    id: `siege-blue-knight-${idx + 1}`,
    name: idx === 0 ? (zh ? '守门主将·罗兰' : 'Commander Roland') : (zh ? `蓝方守军${idx + 1}` : `Blue Guard ${idx + 1}`),
    description: zh ? '镇守城堡主门、侧门与中庭的蓝方骑士。' : 'Blue garrison knight defending the gates and courtyard.',
    factionId: 'blue',
    transform: { x, z, rotationRadians: Math.PI / 2 },
  }))

  const bluePriests = [-10, 0, 10].map((z, idx) => createWorldEntityDefinition('priest', {
    id: `siege-blue-priest-${idx + 1}`,
    name: zh ? `圣堂牧师${idx + 1}` : `Sanctuary Priest ${idx + 1}`,
    description: zh ? '在内城后排治疗并复活守军的蓝方牧师。' : 'Blue priest healing and reviving defenders.',
    factionId: 'blue',
    transform: { x: -36, z, rotationRadians: Math.PI / 2 },
  }))

  const blueCatapults = [-22, 0, 22].map((z, idx) => createWorldEntityDefinition('catapult', {
    id: `siege-blue-catapult-${idx + 1}`,
    name: zh ? `守城投石车${idx + 1}` : `Keep Catapult ${idx + 1}`,
    description: zh ? '从内城越墙反击红方攻城军的守城投石车。' : 'Blue defense catapult firing over the walls.',
    factionId: 'blue',
    transform: { x: -37.5, z, rotationRadians: Math.PI / 2 },
  }))

  // Red Besiegers (攻城方 44 人): 7 Siege Catapults, 23 Assault Knights, 10 Siege Archers, 4 Crimson Priests
  const redCatapultZs = [-27, -18, -9, 0, 9, 18, 27]
  const redCatapults = redCatapultZs.map((z, idx) => createWorldEntityDefinition('catapult', {
    id: `siege-red-catapult-${idx + 1}`,
    name: idx === 3 ? (zh ? '破门投石车' : 'Gatebreaker Catapult') : (zh ? `攻城投石车${idx + 1}` : `Siege Catapult ${idx + 1}`),
    description: zh ? '轰击前哨箭塔、城堡主门、侧门与高墙的重型投石车。' : 'Heavy siege catapult bombarding watchtowers, gates, and walls.',
    factionId: 'red',
    transform: { x: 4.5, z, rotationRadians: -Math.PI / 2 },
  }))

  const redKnightCoords: Array<[number, number]> = [
    [-5.5, -22], [-5.5, -18], [-5.5, -14], [-5.5, -10], [-5.5, -6], [-5.5, -3], [-5.5, 0], [-5.5, 3], [-5.5, 6], [-5.5, 10], [-5.5, 14], [-5.5, 18], [-5.5, 22],
    [-2.5, -19], [-2.5, -13], [-2.5, -8], [-2.5, -4], [-2.5, -1], [-2.5, 2], [-2.5, 5], [-2.5, 9], [-2.5, 14], [-2.5, 19],
  ]
  const redKnights = redKnightCoords.map(([x, z], idx) => createWorldEntityDefinition('knight', {
    id: `siege-red-knight-${idx + 1}`,
    name: idx === 0 ? (zh ? '攻城统帅·黑岩' : 'Warlord Blackrock') : (zh ? `攻城骑士${idx + 1}` : `Siege Knight ${idx + 1}`),
    description: zh ? '劈开拒马与木门、多线强攻城堡的红方重骑。' : 'Red assault knight hacking through barricades and gates.',
    factionId: 'red',
    transform: { x, z, rotationRadians: -Math.PI / 2 },
  }))

  const redArchers = [-24, -18, -12, -6, -2, 2, 6, 12, 18, 24].map((z, idx) => createWorldEntityDefinition('archer', {
    id: `siege-red-archer-${idx + 1}`,
    name: zh ? `攻城射手${idx + 1}` : `Siege Archer ${idx + 1}`,
    description: zh ? '与城墙及前哨蓝方弓手对射压制的红方射手。' : 'Red marksman suppressing tower and wall archers.',
    factionId: 'red',
    transform: { x: 0.5, z, rotationRadians: -Math.PI / 2 },
  }))

  const redPriests = [-15, -5, 5, 15].map((z, idx) => createWorldEntityDefinition('priest', {
    id: `siege-red-priest-${idx + 1}`,
    name: zh ? `红衣祭司${idx + 1}` : `Crimson Priest ${idx + 1}`,
    description: zh ? '随攻城军团推进的红方战地祭司。' : 'Red field priest supporting the siege army.',
    factionId: 'red',
    transform: { x: 1.8, z, rotationRadians: -Math.PI / 2 },
  }))

  // Destruction-first opening siege orders:
  // Catapults bombard forward watchtowers, central gate, north/south sally ports, and wall archers
  redCatapults[0].commandQueue = [{ type: 'attack', target: { kind: 'entity', id: blueWallArchers[1].id } }]
  redCatapults[1].commandQueue = [{ type: 'attack', target: { kind: 'entity', id: blueForwardArchers[0].id } }]
  redCatapults[2].commandQueue = [{ type: 'attack', target: { kind: 'structure', id: 'scenario-castle-siege-sally-ports' } }]
  redCatapults[3].commandQueue = [{ type: 'attack', target: { kind: 'structure', id: 'scenario-castle-siege-gate' } }]
  redCatapults[4].commandQueue = [{ type: 'attack', target: { kind: 'structure', id: 'scenario-castle-siege-gate' } }]
  redCatapults[5].commandQueue = [{ type: 'attack', target: { kind: 'entity', id: blueForwardArchers[2].id } }]
  redCatapults[6].commandQueue = [{ type: 'attack', target: { kind: 'entity', id: blueWallArchers[10].id } }]
  // Vanguard knights split across barricades, central gate, and side sally ports
  for (let i = 0; i < redKnights.length; i += 1) {
    const rk = redKnights[i]
    const targetStructure = rk.transform.z < -12 || rk.transform.z > 12
      ? 'scenario-castle-siege-sally-ports'
      : i % 3 === 0
        ? 'scenario-castle-siege-outposts'
        : 'scenario-castle-siege-gate'
    rk.commandQueue = [{ type: 'attack', target: { kind: 'structure', id: targetStructure } }]
  }

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: false,
    randomSeed: 77123,
    entities: [
      ...blueForwardArchers,
      ...blueWallArchers,
      ...blueCitadelArchers,
      ...blueKnights,
      ...bluePriests,
      ...blueCatapults,
      ...redCatapults,
      ...redKnights,
      ...redArchers,
      ...redPriests,
    ],
  }

  return {
    id: 'scenario-castle-siege',
    title: zh ? '大型城堡攻防战 (80人)' : 'Grand Castle Siege (80 Units)',
    category: zh ? '攻城场景' : 'Castle Siege',
    description: zh
      ? '80 人史诗多层次可破坏攻城战（36v44，350+ 零悬空积木）：城外 2 座前哨木塔与拒马、64 颗粒宽主城墙 + 主门与南北双侧门、内城高台与石柱；20 名蓝方高地弓手居高齐射，红方 7 台重型投石车与重骑多线破门拆塔。'
      : 'Epic 80-unit multi-layer destructible fortress siege (36v44, 350+ grounded bricks): 2 forward watchtowers, barricades, 64-stud main wall with 3 timber gates, inner citadel, 20 elevated archers vs 7 siege catapults.',
    plan,
    world,
  }
}

export const createDefaultWorldScenarios = (locale: Locale): WorldScenarioAsset[] => [
  createBorderTavernScenario(locale),
  createSiegeTeamBattleScenario(locale),
  createCastleSiegeScenario(locale),
]
