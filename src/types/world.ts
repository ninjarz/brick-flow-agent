export type WorldEntityKind = 'actor' | 'vehicle' | 'projectile' | 'interactive' | 'effect'

export type WorldEntityControllerKind = 'rule' | 'player' | 'ai'
export const WORLD_PROJECTILE_KINDS = [
  'arrow', 'stone', 'spell', 'fireball',
  'disarm-ray', 'petrify-bolt', 'phoenix-nova', 'piercing-hex', 'dark-curse',
  'arcane-bolt', 'shadow-hex', 'water-orb',
  'bone-shard', 'gale',
  'great-arrow',
] as const
export type WorldProjectileKind = typeof WORLD_PROJECTILE_KINDS[number]

export type WorldTargetKind = 'entity' | 'brick' | 'structure' | 'waypoint'

export type WorldTargetRef =
  | { kind: 'entity'; id: string }
  | { kind: 'brick'; id: string }
  | { kind: 'structure'; id: string }
  | { kind: 'waypoint'; id: string }

export type WorldEntityCommand =
  | { type: 'stop' }
  | { type: 'wander'; seed?: number }
  | { type: 'move'; target: WorldTargetRef; procession?: boolean; engage?: boolean; autonomous?: boolean }
  | { type: 'attack'; target: Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>; autonomous?: boolean }
  | { type: 'revive'; target: WorldTargetRef & { kind: 'entity' }; autonomous?: boolean }
  | { type: 'guard'; target: WorldTargetRef }
  | { type: 'follow'; target: WorldTargetRef & { kind: 'entity' }; autonomous?: boolean }
  | { type: 'interact'; target: WorldTargetRef; speechText?: string }
  | { type: 'patrol'; waypointIds: string[] }

export type WorldEntityTransform = {
  x: number
  y: number
  z: number
  rotationRadians: number
}

export type WorldCombatTotals = {
  damage: number
  healing: number
  defeats: number
}

export type WorldCombatNumber = {
  sequence: number
  kind: 'damage' | 'heal' | 'status'
  amount: number
  label?: string
  timeSeconds: number
}

export type WorldEntityNavigationState = {
  status: 'idle' | 'planning' | 'moving' | 'blocked'
  target?: WorldTargetRef
  plannedTargetPoint?: { x: number; z: number }
  usesSteps?: boolean
  blockedSinceSeconds?: number
  path: Array<{ x: number; y: number; z: number }>
  pathIndex: number
}

export type WorldEntitySpeech = {
  message: WorldEntityCommand['type'] | 'chat-greeting' | 'chat-question' | 'chat-support' | 'chat-reply' | 'chat-agree'
    | 'combat-attack' | 'combat-hurt' | 'combat-victory' | 'revive-success' | 'revived' | 'scenario-dialogue'
  text?: string
  targetName?: string
  expiresAtSeconds: number
}

export type WorldCharacterSpark = {
  /** A durable motivation. The simulation and director may pursue it, but never treat it as a command. */
  motive: string
  /** A few stable behavioral traits used to break ties between otherwise valid actions. */
  temperament: string
  /** A concise style guide for authored or AI-generated speech. */
  voice: string
  /** 0 = reactive, 1 = very likely to volunteer an action or line. */
  initiative: number
}

export type WorldEntityGoal = {
  summary: string
  source: 'seed' | 'player' | 'scenario' | 'ai'
  target?: WorldTargetRef
  commandType?: WorldEntityCommand['type']
  updatedAtSeconds: number
  status: 'active' | 'queued'
}

export type WorldEntity = {
  stamina?: { value: number; delay: number; running: boolean; exhausted: boolean }
  id: string
  definitionId: string
  kind: WorldEntityKind
  name: string
  description: string
  factionId: string
  partyId?: string
  storylineId?: string
  controller: WorldEntityControllerKind
  health: number
  maxHealth: number
  transform: WorldEntityTransform
  commandQueue: WorldEntityCommand[]
  activeCommand?: WorldEntityCommand
  navigation: WorldEntityNavigationState
  speech?: WorldEntitySpeech
  behaviorState: 'idle' | 'moving' | 'following' | 'guarding' | 'attacking' | 'reviving' | 'blocked' | 'dead'
  /** Scenario protection (extension E1): lethal damage downs the entity instead of defeating it. */
  essential?: boolean
  /** Optional uniform visual scale multiplier (e.g. 1.3 for half-giant characters like Hagrid). */
  visualScale?: number
  /** Scenario area ids the entity occupied on the last simulation step (extension T1). */
  areaIds?: string[]
  combat: {
    cooldownRemainingSeconds: number
    buffs?: import('../lib/battleEffects').Buffs
    autoSkillReadyAt?: Record<string, number>
    telegraph?: {
      skill: import('../lib/battleEffects').Technique
      startedAtSeconds: number
      resolvesAtSeconds: number
      yaw: number
      range: number
    }
    /** Set while an essential entity is downed (extension E1). */
    downedUntilSeconds?: number
    /** Only the manually chosen, still-active story duel can resume after recovery. */
    interruptedDuel?: { actionId: string; targetId: string }
    /** Story damage can defer automatic aid without disabling explicit actions. */
    deferSupportUntilSeconds?: number
    attackTargetId?: string
    lastAttackerId?: string
    lastDamagedAtSeconds?: number
    knockdown?: {
      startedAtSeconds: number
      directionX: number
      directionZ: number
      landedAtSeconds?: number
    }
    lastDamageAmount?: number
    damageIndicatorExpiresAtSeconds?: number
    lastHealAmount?: number
    healIndicatorExpiresAtSeconds?: number
    numbers?: WorldCombatNumber[]
    totals?: WorldCombatTotals
    isBlocking?: boolean
    /** Incremented on each attack/cast for declarative every-N-casts skill triggers. */
    castCount?: number
  }
  autonomy: {
    /** Authored identity for AI decisions that must survive imported ID remapping. */
    decisionKey?: string
    /** Skip spontaneous wandering/social visits. Orders, combat and dialogue still run. */
    holdPositionWhenIdle?: boolean
    /** Allow direct player orders to search across crowded, multi-level districts. */
    longPlayerRoutes?: boolean
    /** Authored, expanded pilgrimage roads: party shoulder and long-route recovery. */
    raisedRoadRoutes?: boolean
    nextDecisionAtSeconds: number
    reviveRetryAfter?: Record<string, number>
    rangedRetryAfter?: Record<string, number>
    supportRepositionRetryAtSeconds?: number
    home: { x: number; z: number }
  }
  physics?: {
    vx: number
    vy: number
    vz: number
    tumbleUntilSeconds?: number
    combatJump?: {
      startedAtSeconds: number
      from: Pick<WorldEntityTransform, 'x' | 'y' | 'z'>
      landing: Pick<WorldEntityTransform, 'x' | 'y' | 'z'>
      strike?: { brickId: string; point: Pick<WorldEntityTransform, 'x' | 'y' | 'z'> }
    }
  }
  mind: {
    spark: WorldCharacterSpark
    /** Ordered short-term agenda. Index 0 is the only active goal; the rest are queued. */
    goals: WorldEntityGoal[]
  }
}

export type WorldParty = {
  id: string
  name: string
  leaderId: string
  members: Array<{
    entityId: string
    status: 'active' | 'reserve'
    joinedAtSeconds: number
  }>
}

export type WorldEventType =
  | 'attack' | 'projectile-impact' | 'damage' | 'miss' | 'defeated' | 'heal' | 'revive' | 'brick-hit' | 'structure-hit'
  | 'interaction' | 'object-interaction' | 'command-issued' | 'command-complete'
  // Scenario extensions v2 (docs/world_scenario_engine_extensions_zh.md).
  | 'area-enter' | 'area-exit' | 'health-threshold' | 'stage-timer' | 'downed'

export type WorldEvent = {
  id: string
  timeSeconds: number
  type: WorldEventType
  actorId: string
  actorName?: string
  targetId?: string
  targetName?: string
  amount?: number
  commandType?: WorldEntityCommand['type']
  commandSource?: WorldEntityControllerKind
  objectAction?: WorldObjectActionKind
  dialogueText?: string
  dialogueSpeakerId?: string
  dialogueListenerId?: string
  projectileKind?: WorldProjectileKind
  blocked?: boolean
  origin?: { x: number; y: number; z: number }
  impactPoint?: { x: number; y: number; z: number }
  /** Health ratio crossed by a `health-threshold` event (extension T2). */
  threshold?: number
}

export type WorldPendingImpact = {
  hostileOnly?: boolean
  id: string
  actorId: string
  target: Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>
  damage: number
  projectileKind: WorldProjectileKind
  impactAtSeconds: number
  impactPoint: { x: number; y: number; z: number }
}

export type WorldMemory = {
  id: string
  eventId: string
  entityId: string
  timeSeconds: number
  type: WorldEvent['type']
  otherId?: string
  otherName?: string
  importance: 1 | 2 | 3
  /** Human-readable event residue used by local relevance retrieval. */
  content?: string
  tags?: string[]
}

export type WorldClue = {
  /** Shared semantic ID. Copies passed between characters keep the same ID. */
  id: string
  holderId: string
  text: string
  kind: 'fact' | 'rumor' | 'secret'
  confidence: number
  tags: string[]
  learnedAtSeconds: number
  sourceEntityId?: string
  sourceEventId?: string
}

export type WorldStory = {
  id: string
  title: string
  body: string
  blocks?: WorldStoryBlock[]
  createdAtSeconds: number
  eventIds: string[]
  characterIds?: string[]
  chapterNumber?: number
  source: 'local' | 'ai'
}

export type WorldStoryBlock =
  | { type: 'narration'; text: string }
  | { type: 'dialogue'; speakerId: string; text: string }

export type WorldRelationship = {
  targetEntityId: string
  affinity: number
  trust?: number
  hostility?: number
  fear?: number
  repeatedInteractionCount?: number
  encounters: number
  lastEventType: WorldEvent['type']
  updatedAtSeconds: number
}

export type WorldDirectorEvent =
  | { type: 'narration'; text: string }
  | { type: 'dialogue'; speakerId: string; listenerId?: string; text: string }
  | { type: 'command'; entityId: string; command: WorldEntityCommand }
  | { type: 'relationship'; fromId: string; toId: string; delta: number; reason: string }
  | { type: 'choice'; label: string; suggestedInput: string }
  | { type: 'end'; summary: string }

export type WorldDirectorEntry = WorldDirectorEvent & {
  id: string
  status?: 'accepted' | 'rejected'
  detail?: string
  before?: number
  after?: number
  execution?: {
    phase: 'queued' | 'approaching' | 'acting' | 'speaking' | 'confirmed' | 'failed' | 'skipped'
    attempt: number
    startedAtSeconds?: number
    finishedAtSeconds?: number
    retryable?: boolean
  }
}

export type WorldDirectorTurn = {
  id: string
  playerText: string
  origin?: 'player' | 'autonomous'
  entries: WorldDirectorEntry[]
  reasoning?: string
  requestMessage?: string
  responseMessage?: string
  validationIssues?: Array<{
    lineNumber: number
    code: string
    raw: string
  }>
  contextStats?: {
    messageCount: number
    estimatedInputTokens: number
    rawTurnCount: number
    memoryTurnCount: number
    compactionTriggered?: boolean
    inputTokens?: number
    outputTokens?: number
    cachedTokens?: number
    totalTokens?: number
    maxOutputTokens?: number
    responseRetryCount?: number
    finishReason?: string
  }
  createdAtSeconds: number
  status: 'completed' | 'stopped' | 'failed'
  error?: string
  checkpoint?: WorldDirectorCheckpoint
}

export type WorldDirectorMemory = {
  summary: string
  lockedFacts?: string[]
  throughTurnId: string
  sourceTurnCount: number
  updatedAtSeconds: number
}

export type WorldNarrativeState = {
  processedEventIds: string[]
  memoriesByEntityId: Record<string, WorldMemory[]>
  cluesByEntityId: Record<string, WorldClue[]>
  relationshipsByEntityId: Record<string, Record<string, WorldRelationship>>
  stories: WorldStory[]
  directorTurns: WorldDirectorTurn[]
  directorMemory?: WorldDirectorMemory
}

export type WorldScenarioTrigger = {
  eventType: WorldEvent['type']
  actorId?: string
  targetId?: string
  commandType?: WorldEntityCommand['type']
  minimumAffinity?: number
  conditions?: WorldScenarioConditionGroup
  /** Once this wait case matched, keep its event until these conditions hold. */
  readyWhen?: WorldScenarioConditionGroup
  /** If true before firing, discard the matched event and listen again. */
  cancelWhen?: WorldScenarioConditionGroup
  /** `health-threshold`: ratio in (0, 1] that the target's health must fall through (T2). */
  threshold?: number
  /** `stage-timer`: seconds after the stage activation (T3). */
  delaySeconds?: number
  /** Any of these triggers also matches; each has its own conditions (T4). */
  alternatives?: WorldScenarioTrigger[]
}

export type WorldScenarioCondition =
  | { type: 'voyage-docked'; entityId: string }
  | { type: 'affinity'; actorId: string; targetId: string; comparison: 'gte' | 'lte'; value: number }
  | { type: 'health-ratio'; entityId: string; comparison: 'gte' | 'lte'; value: number }
  | { type: 'faction'; entityId: string; factionId: string }
  | { type: 'party-member'; entityId: string; leaderId?: string; status?: 'active' | 'reserve' }
  | { type: 'clue'; entityId: string; clueId: string; minimumConfidence?: number }
  | { type: 'scenario-outcome'; scenarioId: string; outcomeId?: string }
  | { type: 'visibility'; target: Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>; visible: boolean }
  | { type: 'entity-alive'; entityId: string; alive: boolean }
  // Scenario extensions v2.
  | { type: 'in-area'; entityId: string; areaId: string }
  | { type: 'near-entity'; entityId: string; targetId: string; maxDistanceStuds: number }
  | { type: 'relationship'; fromId: string; toId: string; metric: WorldRelationshipMetric; comparison: 'gte' | 'lte'; value: number }
  | { type: 'stage-status'; scenarioId: string; stageId: string; status?: 'locked' | 'active' | 'completed'; minRuns?: number }
  | { type: 'party-at-area'; leaderId: string; areaId: string }
  | { type: 'party-size'; leaderId: string; comparison: 'gte' | 'lte'; value: number; aliveOnly?: boolean; status?: 'active' | 'reserve' }
  | { type: 'definition'; entityId: string; definitionId: string }
  | { type: 'stage-elapsed'; comparison: 'gte' | 'lte'; seconds: number }
  | { type: 'alive-count'; entityIds: string[]; comparison: 'gte' | 'lte'; value: number; includeHidden?: boolean }
  | { type: 'entity-downed'; entityId: string; downed: boolean }

export type WorldRelationshipMetric = 'affinity' | 'trust' | 'hostility' | 'fear'

export type WorldScenarioConditionGroup = {
  mode: 'all' | 'any'
  negate?: boolean
  conditions: WorldScenarioCondition[]
}

export type WorldTeleportEffect = 'mist' | 'fade' | 'lightning' | 'spark'

/** Presentation only. Use a graph delay after the jump to hold the next beat. */
export type WorldTeleportAnimation = {
  path: 'instant' | 'line' | 'arc'
  durationSeconds: number
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
  /** Tilt around the direction of travel: 0° above the chord, ±90° to either side. */
  arcAngleDegrees?: number
  /** Peak distance from the straight path; endpoints remain pinned to the landing. */
  arcRadiusStuds?: number
  departureEffects: WorldTeleportEffect[]
  travelEffects: WorldTeleportEffect[]
  arrivalEffects: WorldTeleportEffect[]
}

export type WorldScenarioAction = (
  { type: 'start-voyage'; entityId: string; landing?: boolean }
  | ({ type: 'set-faction-relation' } & WorldFactionRelation)
  | { type: 'set-faction'; entityId: string; factionId: string; ceasefire?: boolean }
  | { type: 'join-party'; entityId: string; leaderId: string; partyName?: string; status?: 'active' | 'reserve' }
  | { type: 'leave-party'; entityId: string }
  | { type: 'issue-command'; entityId: string; command: WorldEntityCommand }
  | { type: 'add-story'; title: string; body: string; characterIds?: string[] }
  | {
      type: 'grant-clue'
      entityId: string
      clue: Pick<WorldClue, 'id' | 'text' | 'kind' | 'confidence' | 'tags'>
    }
  | { type: 'set-visibility'; target: Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>; visible: boolean; hideEffect?: 'collapse' }
  | { type: 'world-object'; brickId: string; action: WorldObjectActionKind; actorId?: string }
  // Scenario extensions v2.
  | {
      type: 'teleport'
      entityId: string
      target: WorldTargetRef
      rotationRadians?: number
      includeParty?: boolean
      suppressAreaEvents?: boolean
      focusCamera?: boolean
      animation?: WorldTeleportAnimation
    }
  | {
      type: 'adjust-relationship'
      fromId: string
      toId: string
      affinityDelta?: number
      trustDelta?: number
      hostilityDelta?: number
      fearDelta?: number
      mutual?: boolean
      reason: string
    }
  | { type: 'set-outcome'; outcomeId: string; lock?: boolean; haltCampaign?: boolean }
  | { type: 'set-definition'; entityId: string; definitionId: string; healthMode?: 'keep-ratio' | 'full' | 'keep-value'; identity?: { name?: string; description?: string } }
  | { type: 'set-health'; entityId: string; mode: 'set-ratio' | 'heal' | 'damage'; value: number; deferSupportSeconds?: number }
  | { type: 'revoke-clue'; entityId: string; clueId: string }
  | { type: 'set-controller'; entityId: string; controller: WorldEntityControllerKind; focusCamera?: boolean }
  | { type: 'set-scenario-state'; scenarioId: string; state: 'enabled' | 'disabled' | 'halted'; reason?: string }
  | { type: 'set-essential'; entityId: string; essential: boolean }
) & {
  /** Delay after the previous action before this action is applied. */
  delaySeconds?: number
}

export type WorldObjectActionKind = 'open' | 'close' | 'toggle' | 'power-on' | 'power-off' | 'inspect'

export type WorldScenarioDialogueLine = {
  id: string
  speakerId: string
  /** Explicit addressee for this line; otherwise face another visible speaker. */
  listenerId?: string
  text: string
  durationSeconds: number
}

export type WorldScenarioAiConfig = {
  mode: 'dialogue' | 'choice'
  instruction: string
  speakerIds?: string[]
  maxDialogueLines?: number
  fallbackBranchId?: string
}

export type WorldScenarioArea = {
  id: string
  name: string
  /** Standing height for a box/circle's walk-to point; not a trigger boundary. */
  waypointY?: number
  /** Horizontal displacement from the trigger center; stays relative on import. */
  waypointOffset?: { x: number; z: number }
  shape:
    | { kind: 'structure'; structureId: string; padding?: number }
    | { kind: 'box'; minX: number; maxX: number; minZ: number; maxZ: number; minY?: number; maxY?: number }
    | { kind: 'circle'; x: number; z: number; radius: number }
}

export type WorldScenarioGroupColor = 'amber' | 'blue' | 'green' | 'purple'

export type WorldScenarioGroup = {
  id: string
  title: string
  color: WorldScenarioGroupColor
  x: number
  y: number
  width: number
  height: number
}

export type WorldScenarioRuntime = {
  id: string
  assetId: string
  title: string
  description: string
  enabled?: boolean
  priority?: number
  mutexGroup?: string
  castEntityIds?: string[]
  groups?: WorldScenarioGroup[]
  processedEventIds: string[]
  claimedEventIds?: string[]
  outcomeId?: string
  authoringVersion?: number
  /** Scenario areas used by `area-enter` / `area-exit` / `in-area` (2.4). */
  areas?: WorldScenarioArea[]
  /** Set by `set-outcome` with `lock`; completion no longer overwrites `outcomeId` (R3). */
  outcomeLocked?: boolean
  /** Storylines sharing a campaign stop together on `haltCampaign` (R8). */
  campaignId?: string
  /** Terminal stop written by `haltCampaign` or `set-scenario-state(halted)` (R8). */
  haltedAtSeconds?: number
  haltReason?: string
  /** Per node / target / threshold arming state for `health-threshold` (S4). Keys: `${nodeId}|${targetId}|${threshold}`. */
  disarmedThresholds?: string[]
  /** Optional 2D swimlane position on the unified story graph canvas; omitted = auto vertical stack. */
  lanePosition?: { x: number; y: number }
  /** Node graph storyline. */
  graph: WorldScenarioGraph
  graphState?: WorldScenarioGraphState
}

export type WorldScenarioGraphNodeKind = 'start' | 'wait' | 'check' | 'dialogue' | 'action' | 'delay' | 'join' | 'outcome'

type WorldScenarioGraphNodeBase = {
  id: string
  title?: string
  /** Wait nodes: what the player should do, shown as the current objective. */
  description?: string
  position?: { x: number; y: number }
}

export type WorldScenarioWaitCase = { id: string; label?: string; trigger: WorldScenarioTrigger }
export type WorldScenarioCheckCase = { id: string; label?: string; conditions: WorldScenarioConditionGroup }

/**
 * Output ports: start / action / delay / join → `out`; wait → each case id + `timeout`;
 * check → each case id + `else`; dialogue → `out`, or each choice id; outcome → `out` when `endStoryline` is false.
 */
export type WorldScenarioGraphNode = WorldScenarioGraphNodeBase & (
  | { kind: 'start' }
  | { kind: 'wait'; cases: WorldScenarioWaitCase[]; timeoutSeconds?: number; cooldownSeconds?: number }
  | { kind: 'check'; cases: WorldScenarioCheckCase[] }
  | {
      kind: 'dialogue'
      lines: WorldScenarioDialogueLine[]
      ai?: WorldScenarioAiConfig
      /** AI choice mode: one output port per choice; a choice may bring its own lines. */
      choices?: Array<{ id: string; label: string; aiGuidance?: string; lines?: WorldScenarioDialogueLine[] }>
      fallbackChoiceId?: string
    }
  /** The action's `delaySeconds` is a wait before it runs. */
  | { kind: 'action'; action: WorldScenarioAction }
  | { kind: 'delay'; seconds: number }
  | { kind: 'join'; mode: 'all' | 'any'; cancelOthers?: boolean }
  | { kind: 'outcome'; outcomeId: string; lock?: boolean; haltCampaign?: boolean; endStoryline?: boolean }
)

export type WorldScenarioGraphEdge = {
  id: string
  from: { nodeId: string; port: string }
  to: string
}

export type WorldScenarioGraph = {
  nodes: WorldScenarioGraphNode[]
  edges: WorldScenarioGraphEdge[]
}

export type WorldScenarioGraphToken = {
  id: string
  nodeId: string
  status: 'running' | 'waiting' | 'queued' | 'dialogue' | 'delay' | 'ai'
  activatedAtSeconds: number
  /** Wait nodes only see events after this one (events that existed when the token was created are old). */
  afterEventId?: string
  triggerEventId?: string
  fromNodeId?: string
  readyAtSeconds?: number
  queuedAtSeconds?: number
  requestedAtSeconds?: number
  dialogue?: { lineIndex: number; lineEndsAtSeconds: number }
  aiResolved?: boolean
  aiLines?: WorldScenarioDialogueLine[]
  choiceId?: string
  /** This path already holds the dialogue lane (it does not queue again). */
  lane?: boolean
  /** A wait node matched while the lane was busy: the case to take once it frees. */
  queuedCaseId?: string
}

export type WorldScenarioGraphState = {
  tokens: WorldScenarioGraphToken[]
  nodeRunCounts: Record<string, number>
  nodeLastFiredAt: Record<string, number>
  joinArrivals: Record<string, string[]>
  /** Events already used by a wait node of this storyline. */
  consumedEventIds: string[]
  nextTokenSeq: number
  ended?: boolean
}

export type WorldEntityBody =
  | {
      shape: 'capsule'
      radiusStuds: number
      heightStuds: number
      eyeHeightStuds: number
      attackOriginHeightStuds: number
    }
  | {
      shape: 'box'
      widthStuds: number
      heightStuds: number
      depthStuds: number
      eyeHeightStuds: number
      attackOriginHeightStuds: number
    }

export type WorldAttackVfxKind =
  | 'cleave' | 'necro-slash' | 'pike-thrust' | 'quake-slam'
  | 'fire-blast' | 'blast' | 'arrow-hit' | 'lightning' | 'heal'

export type WorldAttackVfxSpec = {
  kind: WorldAttackVfxKind
  color?: string
  accentColor?: string
  radiusStuds?: number
  sound?: 'sword' | 'explosion' | 'spell' | 'arrow' | 'catapult' | 'heal'
}

export type WorldCombatSkillEffect = {
  /** Area splash: circle around impact/target or forward cone from attacker. */
  splash?: {
    shape: 'circle' | 'cone'
    radiusStuds: number
    coneDegrees?: number
    damageRatio: number
    applyOnHitToSplash?: boolean
    allyHealAmount?: number
  }
  /** Linear pierce hitting additional hostile(s) behind the primary target. */
  pierce?: {
    maxExtraTargets: number
    rangeBehindStuds: number
    widthStuds: number
    damageRatio: number
  }
  /** Chain lightning / arc bounce between nearby enemies. */
  chain?: {
    jumpRangeStuds: number
    damageFactors: readonly number[]
  }
  /** Flat HP restored to the attacker on landing a hit. */
  lifestealHp?: number
  /** Knockback / launch / knockdown / move-interrupt applied on hit. */
  knockback?: {
    horizontalSpeed: number
    verticalSpeed?: number
    knockdown?: boolean
    interruptMove?: boolean
  }
  /** Extra cooldown seconds added to the struck target (slow / stagger / petrify). */
  cooldownSlowSeconds?: number
  /** Ignores shield block & frontal arrow damage reduction. */
  ignoreBlock?: boolean
  /** Heals nearby ally/allies on hit or every N casts. */
  allyPulseHeal?: {
    radiusStuds: number
    amount: number
    excludeSelf?: boolean
    mode: 'lowest-single' | 'all-in-range'
    everyNCasts?: number
    replaceAttack?: boolean
  }
}

export type WorldEntityCombatSpec = {
  maxHealth: number
  attackRangeStuds: number
  minimumRangeStuds?: number
  damage: number
  windupSeconds: number
  cooldownSeconds: number
  projectileKind?: WorldProjectileKind
  /** Damage multiplier against bricks and structures (e.g. 2 for siege/troll/rake). */
  structureDamageMultiplier?: number
  /** Maximum simultaneous hostile targets struck per attack (e.g. 6 for six-headed monster). */
  maxSimultaneousTargets?: number
  /** Immune to knockback, launch and shockwave knockdown. */
  knockbackImmune?: boolean
  /** Shield block / frontal arrow mitigation / charge behavior. */
  defense?: {
    frontalArrowDamageScale?: number
    blockDamageScale?: number
    autoBlock?: boolean
    chargeRangeStuds?: number
  }
  /** Declarative on-hit / AoE / lifesteal / slow / pulse-heal effects. */
  effects?: WorldCombatSkillEffect
  /** Secondary attack mode chosen automatically when target distance falls inside [min, max]. */
  alternateAttack?: {
    minRangeStuds: number
    maxRangeStuds: number
    damage: number
    projectileKind?: WorldProjectileKind
    effects?: WorldCombatSkillEffect
    vfx?: WorldAttackVfxSpec
  }
  /** Non-combatant / fleeing / untargetable / low-threat AI traits. */
  behavior?: {
    nonCombatant?: boolean
    fleeWhenAttacked?: 'away' | 'leader'
    untargetable?: boolean
    lowThreatPriority?: boolean
  }
  /** Primary attack VFX & audio override. */
  vfx?: WorldAttackVfxSpec
}

export type WorldEntitySupportSpec = {
  reviveRangeStuds: number
  reviveHealthRatio: number
  reviveWindupSeconds: number
  reviveCooldownSeconds: number
  heal?: {
    rangeStuds: number
    amount: number
    triggerHealthRatio?: number
    interruptAttackRatio?: number
    escortFrontline?: boolean
    vfxColor?: string
  }
}

export type WorldEntityDefinition = {
  id: string
  displayName: string
  description: string
  kind: WorldEntityKind
  role: 'melee' | 'ranged' | 'siege' | 'civilian' | 'utility'
  nameCandidates: string[]
  visual: {
    kind: 'brick-assembly' | 'minifigure' | 'custom-model'
    heightStuds: number
    widthStuds: number
    depthStuds: number
  }
  body: WorldEntityBody
  movement: {
    speedStudsPerSecond: number
    turningRadiansPerSecond: number
    turningRadiusStuds: number
  }
  perception: {
    detectionRangeStuds: number
  }
  combat: WorldEntityCombatSpec
  support?: WorldEntitySupportSpec
}

export type WorldCameraFocusRequest = {
  id: string
  entityId: string
  requestedAtSeconds: number
  kind?: 'arrival'
}

export type WorldTeleportCue = {
  id: string
  atSeconds: number
  from: { x: number; y: number; z: number }
  to: { x: number; y: number; z: number }
  entityId?: string
  animation?: WorldTeleportAnimation
}

export type WorldVoyageWalk = {
  entityId: string
  points: Array<{ x: number; y: number; z: number }>
}

/**
 * One authored rigid platform. The build plan always stays at departure;
 * deck bounds are in that space, all route points are relative to it.
 * Rider transforms, on the other hand, are always saved in world space.
 */
export type WorldVoyage = {
  phase: 'idle' | 'boarding' | 'sailing' | 'docked'
  brickIds: string[]
  passengerIds: string[]
  /** Keep docked crew from starting ambient visits or wandering within this area. */
  holdAreaId?: string
  walking?: 'boarding' | 'landing'
  /** Remaining world-space approach waypoints, drained from the front. */
  routes?: WorldVoyageWalk[]
  landing?: WorldVoyageWalk[]
  deck: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }
  durationSeconds: number
  elapsedSeconds: number
  via?: Array<{ x: number; z: number }>
  displacement: { x: number; z: number }
}

export type WorldFactionDefinition = { id: string; name: string; color: string }
export type WorldFactionRelation = { a: string; b: string; relation: 'allied' | 'hostile' | 'neutral' }
export type WorldState = {
  /** Custom factions only. The three historical factions are implicit. */
  factions?: WorldFactionDefinition[]
  factionRelations?: WorldFactionRelation[]
  voyage?: WorldVoyage
  id: string
  planId: string
  randomSeed: number
  elapsedSeconds: number
  paused: boolean
  scenarioAssetId?: string
  /** A rebuilt scene can share all its names and IDs with a bundled original. */
  scenarioSource?: 'file' | 'renovation-example'
  entities: WorldEntity[]
  parties: WorldParty[]
  events: WorldEvent[]
  /** Persisted with plan changes so object toggles cannot replay after recovery. */
  appliedObjectEventIds?: string[]
  pendingImpacts: WorldPendingImpact[]
  narrative: WorldNarrativeState
  scenarios: WorldScenarioRuntime[]
  hiddenTargets: Array<Extract<WorldTargetRef, { kind: 'entity' | 'brick' | 'structure' }>>
  settings?: WorldSettings
  /** Transient camera focus request emitted by scenario actions (not persisted). */
  cameraFocusRequest?: WorldCameraFocusRequest
  /** Transient visual cues; never damage authored bricks or replay on restore. */
  structureCollapseCues?: Array<{ sequence: number; structureId: string }>
  /** Presentation only: successful story jumps never enter the story event queue. */
  teleportCue?: WorldTeleportCue
}

export type WorldDirectorCheckpoint = Omit<WorldState, 'narrative'> & {
  narrative: Omit<WorldNarrativeState, 'directorTurns'>
  directorTurnIds: string[]
}

export type WorldPlayerControlScope = 'all' | 'player-only' | 'whitelist'

export type WorldSettings = {
  autoOpenStoryDock: boolean
  gravityCollapseEnabled: boolean
  showSpeechBubbles: boolean
  showNameplates: boolean
  /** Bypass automatic crowd reduction when names are enabled. */
  showAllNameplates?: boolean
  /** Restricts which characters the player may control in third-person / Tab switching. */
  playerControlScope: WorldPlayerControlScope
  /** Character IDs allowed when `playerControlScope === 'whitelist'`. */
  controllableEntityIds: string[]
}

export const defaultWorldSettings: WorldSettings = {
  autoOpenStoryDock: false,
  gravityCollapseEnabled: true,
  showSpeechBubbles: true,
  showNameplates: true,
  showAllNameplates: false,
  playerControlScope: 'all',
  controllableEntityIds: [],
}
