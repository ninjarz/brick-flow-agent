import type { WorldEntityDefinition } from '../types/world'

const standardMinifigureHeightStuds = 5

export const worldEntityDefinitions: WorldEntityDefinition[] = [
  {
    id: 'knight',
    displayName: '骑士',
    description: '身着酒红纹章战袍与披风、手持剑盾的乐高人仔，会接近并攻击附近敌人。',
    kind: 'actor',
    role: 'melee',
    nameCandidates: ['亚瑟', '罗兰', '莱昂', '加文', '伊文', '布兰'],
    visual: {
      kind: 'brick-assembly',
      heightStuds: standardMinifigureHeightStuds,
      widthStuds: 2,
      depthStuds: 1.5,
    },
    body: {
      shape: 'capsule',
      radiusStuds: 0.72,
      heightStuds: 4.8,
      eyeHeightStuds: 4.2,
      attackOriginHeightStuds: 3.1,
    },
    movement: {
      speedStudsPerSecond: 2.8,
      turningRadiansPerSecond: Math.PI * 1.8,
      turningRadiusStuds: 0.45,
    },
    perception: {
      detectionRangeStuds: 12,
    },
    combat: {
      maxHealth: 165,
      attackRangeStuds: 2.2,
      damage: 14,
      windupSeconds: 0.5,
      cooldownSeconds: 1.3,
    },
  },
  {
    id: 'archer',
    displayName: '弓箭手',
    description: '身着森林绿猎装、留辫发并装备弓与箭筒的乐高人仔，保持距离射击，箭矢受视线遮挡。',
    kind: 'actor',
    role: 'ranged',
    nameCandidates: ['艾琳', '罗宾', '希尔', '芬恩', '梅芙', '凯拉'],
    visual: {
      kind: 'brick-assembly',
      heightStuds: standardMinifigureHeightStuds,
      widthStuds: 2,
      depthStuds: 1.5,
    },
    body: {
      shape: 'capsule',
      radiusStuds: 0.68,
      heightStuds: 4.8,
      eyeHeightStuds: 4.2,
      attackOriginHeightStuds: 3.8,
    },
    movement: {
      speedStudsPerSecond: 2.7,
      turningRadiansPerSecond: Math.PI * 2,
      turningRadiusStuds: 0.4,
    },
    perception: {
      detectionRangeStuds: 16,
    },
    combat: {
      maxHealth: 110,
      attackRangeStuds: 11,
      minimumRangeStuds: 3.5,
      damage: 10,
      windupSeconds: 0.6,
      cooldownSeconds: 1.35,
      projectileKind: 'arrow',
    },
  },
  {
    id: 'catapult',
    displayName: '投石车',
    description: '缓慢移动的攻城单位，以抛物线向远处目标投射石弹。',
    kind: 'vehicle',
    role: 'siege',
    nameCandidates: ['雷鸣号', '碎城者', '灰岩号', '远山号', '铁臂号', '风暴号'],
    visual: {
      kind: 'brick-assembly',
      heightStuds: 4,
      widthStuds: 4,
      depthStuds: 6,
    },
    body: {
      shape: 'box',
      widthStuds: 3.6,
      heightStuds: 3.8,
      depthStuds: 5.6,
      eyeHeightStuds: 3,
      attackOriginHeightStuds: 3.5,
    },
    movement: {
      speedStudsPerSecond: 1.15,
      turningRadiansPerSecond: Math.PI * 0.55,
      turningRadiusStuds: 2.4,
    },
    perception: {
      detectionRangeStuds: 24,
    },
    combat: {
      maxHealth: 270,
      attackRangeStuds: 18,
      minimumRangeStuds: 7.5,
      damage: 30,
      windupSeconds: 1.3,
      cooldownSeconds: 4.2,
      projectileKind: 'stone',
    },
  },
  {
    id: 'priest',
    displayName: '牧师',
    description: '银发、象牙白祭服与深蓝披风的乐高人仔，手持法杖，会接近并复活倒下的友方。',
    kind: 'actor',
    role: 'utility',
    nameCandidates: ['艾登', '塞拉', '米迦勒', '伊莱', '露西亚', '诺亚'],
    visual: {
      kind: 'brick-assembly',
      heightStuds: standardMinifigureHeightStuds,
      widthStuds: 2,
      depthStuds: 1.5,
    },
    body: {
      shape: 'capsule',
      radiusStuds: 0.7,
      heightStuds: 4.8,
      eyeHeightStuds: 4.2,
      attackOriginHeightStuds: 3.6,
    },
    movement: {
      speedStudsPerSecond: 2.2,
      turningRadiansPerSecond: Math.PI * 1.7,
      turningRadiusStuds: 0.45,
    },
    perception: {
      detectionRangeStuds: 14,
    },
    combat: {
      maxHealth: 120,
      attackRangeStuds: 6.5,
      damage: 8,
      windupSeconds: 0.65,
      cooldownSeconds: 1.55,
    },
    support: {
      reviveRangeStuds: 1.8,
      reviveHealthRatio: 0.45,
      reviveWindupSeconds: 1.8,
      reviveCooldownSeconds: 12,
    },
  },
]

export const worldEntityDefinitionById = new Map(
  worldEntityDefinitions.map((definition) => [definition.id, definition]),
)
