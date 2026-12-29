import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { requestLlmJsonContent, requestLlmTextStream, testLlmConnection } from '../lib/llmGenerator'
import { clearLlmConnection, saveLlmConnection } from '../lib/llmConfig'
import {
  beginWorldDirectorPlayback,
  finishWorldDirectorPlayback,
  isWorldDirectorDialogueVisible,
  isWorldDirectorPlaybackSettledIgnoringSpeech,
  type WorldDirectorPlaybackSession,
} from '../lib/worldDirectorPlayback'
import { createWorldDirectorSequenceRunner } from '../lib/worldDirectorSequence'
import {
  getWorldDirectorReplayEntries,
  replaceWorldDirectorTurnEntry,
  restoreWorldDirectorCheckpoint,
} from '../lib/worldDirectorReplay'
import {
  buildDirectorCompactionPrompt,
  buildDirectorMessages,
  createDirectorMemoryCheckpoint,
  createFallbackDirectorSummary,
  estimateDirectorMessagesTokens,
  getDirectorTurnsAfterMemory,
  parseDirectorCompactionSummary,
  planDirectorCompaction,
} from '../lib/worldDirectorContext'
import { addWorldStory, createLocalTavernStory } from '../lib/worldNarrative'
import { playTavernActivity, type TavernActivityKind } from '../lib/worldTavernActivities'
import { applyTavernAiResponse, requestTavernAiActivity } from '../lib/worldTavernAi'
import {
  buildTavernDirectorPrompt,
  createTavernDirectorStreamParser,
  tavernDirectorSystemPrompt,
  type TavernDirectorEntry,
  type TavernDirectorEvent,
  type TavernDirectorStreamPreview,
} from '../lib/worldTavernDirector'
import { createWorldAiSnapshot } from '../lib/worldAi'
import { graphHasDialogueToken, graphPendingAi } from '../lib/worldScenarioGraph'
import { scenarioTriggerActorIds } from '../lib/worldScenarioObjectives'
import { advanceWorldScenarios } from '../lib/worldScenarioRuntime'
import type { aiTasks as aiTasksSingleton } from '../lib/aiTasks'
import type { createWorkspaceSession } from '../lib/workspaceSession'
import type { BuildPlan, LlmConfig } from '../types/bricks'
import type { Locale } from '../types/locale'
import type { WorldDirectorTurn, WorldState } from '../types/world'

const tavernDirectorPlaybackTimeoutMs = 15_000
const tavernScenarioDialogueTimeoutMs = 60_000

export type TavernDirectorPlaybackRefState = {
  controller: AbortController
  session: WorldDirectorPlaybackSession
  simulationStarted: boolean
}

export function useTavernDirector({
  worldRef,
  setWorld,
  planRef,
  locale,
  t,
  llmConfig,
  llmConfigComplete,
  isLlmConnectionVerified,
  setIsLlmConnectionVerified,
  setIsTestingLlmConfig,
  setLlmConfigFeedback,
  workspaceSession,
  aiTasks,
}: {
  worldRef: MutableRefObject<WorldState>
  setWorld: Dispatch<SetStateAction<WorldState>>
  planRef: MutableRefObject<BuildPlan>
  locale: Locale
  t: (key: string) => string
  llmConfig: LlmConfig
  llmConfigComplete: boolean
  isLlmConnectionVerified: boolean
  setIsLlmConnectionVerified: Dispatch<SetStateAction<boolean>>
  setIsTestingLlmConfig: Dispatch<SetStateAction<boolean>>
  setLlmConfigFeedback: Dispatch<SetStateAction<{ tone: 'success' | 'warning' | 'error'; text: string } | undefined>>
  workspaceSession: ReturnType<typeof createWorkspaceSession>
  aiTasks: typeof aiTasksSingleton
}) {
  const [isTavernAiThinking, setIsTavernAiThinking] = useState(false)
  const [isTavernDirectorThinking, setIsTavernDirectorThinking] = useState(false)
  const tavernAiAbortRef = useRef<AbortController>()
  const tavernDirectorAbortRef = useRef<AbortController>()
  const tavernDirectorPlaybackRef = useRef<TavernDirectorPlaybackRefState>()

  const abortAllTavernTasks = useCallback(() => {
    tavernAiAbortRef.current?.abort()
    tavernAiAbortRef.current = undefined
    tavernDirectorAbortRef.current?.abort()
    tavernDirectorAbortRef.current = undefined
    tavernDirectorPlaybackRef.current?.controller.abort()
    tavernDirectorPlaybackRef.current = undefined
    setIsTavernAiThinking(false)
    setIsTavernDirectorThinking(false)
  }, [])

  const generateTavernStory = useCallback((focusEntityId?: string) => {
    setWorld((current) => addWorldStory(current, createLocalTavernStory(current, locale, focusEntityId)))
  }, [locale, setWorld])

  const runTavernActivity = useCallback((activity: TavernActivityKind, focusEntityId?: string) => {
    const result = playTavernActivity(worldRef.current, activity, locale, focusEntityId)
    if (!result) return undefined

    setWorld(result.world)
    return result
  }, [locale, setWorld, worldRef])

  const runAiTavernActivity = useCallback(async (activity: TavernActivityKind, focusEntityId?: string) => {
    if (!llmConfigComplete || isTavernAiThinking) return undefined
    const requestEpoch = workspaceSession.getEpoch()
    const startingWorld = worldRef.current
    const base = playTavernActivity(startingWorld, activity, locale, focusEntityId)
    if (!base) return undefined

    setWorld(base.world)
    tavernAiAbortRef.current?.abort()
    const controller = new AbortController()
    tavernAiAbortRef.current = controller
    setIsTavernAiThinking(true)
    try {
      const response = await requestTavernAiActivity({
        world: startingWorld,
        activity,
        base,
        config: llmConfig,
        locale,
        signal: controller.signal,
      })
      if (controller.signal.aborted || workspaceSession.getEpoch() !== requestEpoch || worldRef.current.id !== startingWorld.id) return undefined
      const result = applyTavernAiResponse(worldRef.current, base, response)

      setWorld(result.world)
      return result
    } catch {
      if (controller.signal.aborted) return undefined
      return {
        ...base,
        world: worldRef.current,
        notice: locale === 'zh-CN'
          ? 'AI 主持暂时离席，已保留本地结果。'
          : 'The AI host stepped away; the local result was kept.',
      }
    } finally {
      if (tavernAiAbortRef.current === controller) {
        tavernAiAbortRef.current = undefined
        setIsTavernAiThinking(false)
      }
    }
  }, [isTavernAiThinking, llmConfig, llmConfigComplete, locale, setWorld, workspaceSession, worldRef])

  const compactTavernDirectorHistory = useCallback(async ({
    currentRequest = '',
    signal,
  }: {
    currentRequest?: string
    signal?: AbortSignal
  } = {}) => {
    const requestEpoch = workspaceSession.getEpoch()
    const contextWorld = worldRef.current
    const compactionPlan = planDirectorCompaction({
      systemPrompt: tavernDirectorSystemPrompt,
      memory: contextWorld.narrative.directorMemory,
      turns: contextWorld.narrative.directorTurns,
      currentRequest,
    })
    if (!compactionPlan?.candidateTurns.length) return { compactedTurns: 0, triggered: false }
    let summary = ''
    if (llmConfigComplete) {
      try {
        const compacted = await requestLlmJsonContent({
          config: llmConfig,
          systemPrompt: 'You compact interactive story history into durable factual memory. Return JSON only.',
          userPrompt: buildDirectorCompactionPrompt(
            contextWorld.narrative.directorMemory,
            compactionPlan.candidateTurns,
            locale,
          ),
          locale,
          signal,
          temperature: 0.1,
          maxTokens: 1_600,
        })
        summary = parseDirectorCompactionSummary(compacted)
      } catch (error) {
        if (signal?.aborted) throw error
      }
    }
    if (!summary) {
      summary = createFallbackDirectorSummary(
        contextWorld.narrative.directorMemory,
        compactionPlan.candidateTurns,
        locale,
      )
    }
    if (signal?.aborted || workspaceSession.getEpoch() !== requestEpoch || worldRef.current.id !== contextWorld.id) return { compactedTurns: 0, triggered: false }
    const throughTurn = compactionPlan.candidateTurns[compactionPlan.candidateTurns.length - 1]
    if (!summary || !throughTurn) return { compactedTurns: 0, triggered: false }
    const latestWorld = worldRef.current
    const previousMemory = latestWorld.narrative.directorMemory
    const memory = createDirectorMemoryCheckpoint({
      memory: previousMemory,
      summary,
      throughTurnId: throughTurn.id,
      compactedTurnCount: compactionPlan.candidateTurns.length,
      updatedAtSeconds: latestWorld.elapsedSeconds,
    })
    const compactedWorld = {
      ...latestWorld,
      narrative: {
        ...latestWorld.narrative,
        directorMemory: memory,
      },
    }

    setWorld(compactedWorld)
    return { compactedTurns: compactionPlan.candidateTurns.length, triggered: true, memory }
  }, [llmConfig, llmConfigComplete, locale, setWorld, workspaceSession, worldRef])

  const runTavernDirectorTurn = useCallback(async (
    playerText: string,
    recentEntries: TavernDirectorEntry[],
    onEntry: (entry: TavernDirectorEntry) => void,
    onProgress: (progress: { reasoningDelta?: string; preview?: TavernDirectorStreamPreview }) => void,
  ) => {
    if (!llmConfigComplete) throw new Error(locale === 'zh-CN' ? 'LLM 配置不完整。' : 'LLM configuration is incomplete.')
    if (isTavernDirectorThinking) throw new Error(locale === 'zh-CN' ? '上一轮剧情仍在演绎。' : 'The previous story turn is still running.')
    void recentEntries
    const previousPlayback = tavernDirectorPlaybackRef.current
    tavernDirectorAbortRef.current?.abort()
    const controller = new AbortController()
    tavernDirectorAbortRef.current = controller
    return aiTasks.run('director', controller.signal, async taskSignal => {
      taskSignal.addEventListener('abort', () => controller.abort(), { once: true })
      aiTasks.bind(taskSignal, controller.signal)
      const playbackStart = previousPlayback
        ? {
            world: worldRef.current.paused ? worldRef.current : { ...worldRef.current, paused: true },
            session: previousPlayback.session,
          }
        : beginWorldDirectorPlayback(worldRef.current)
      const playback = {
        controller,
        session: playbackStart.session,
        simulationStarted: false,
      }
      tavernDirectorPlaybackRef.current = playback
      if (playbackStart.world !== worldRef.current) {
        setWorld(playbackStart.world)
      }
      setIsTavernDirectorThinking(true)
      const requestPlan = planRef.current
      let eventCount = 0
      let requestMessage = ''
      let responseMessage = ''
      let contextStats: WorldDirectorTurn['contextStats']
      let validationIssues: WorldDirectorTurn['validationIssues']
      let streamFinished = false
      let lastDialogueEntryIndex = 0
      let lastDialogue: Extract<TavernDirectorEvent, { type: 'dialogue' }> | undefined
      const sequenceRunner = createWorldDirectorSequenceRunner({
        getWorld: () => worldRef.current,
        setWorld: (nextWorld) => {
          if (controller.signal.aborted) return
          setWorld(nextWorld)
        },
        readPlan: () => planRef.current,
        signal: controller.signal,
        timeoutMs: tavernDirectorPlaybackTimeoutMs,
        onSimulationStartedChange: (started) => {
          playback.simulationStarted = started
        },
      })
      const parser = createTavernDirectorStreamParser(
        (event) => {
          eventCount += 1
          const entryIndex = eventCount
          if (event.type === 'dialogue') {
            lastDialogueEntryIndex = entryIndex
            lastDialogue = event
          }
          void sequenceRunner.enqueue(event, {
            id: `director-entry-${Date.now().toString(36)}-${entryIndex}`,
            finishDialogueWhenVisible: () => streamFinished && entryIndex === lastDialogueEntryIndex,
            onEntry,
          })
        },
        (preview) => onProgress({ preview }),
      )
      try {
        if (!isLlmConnectionVerified) {
          setIsTestingLlmConfig(true)
          setLlmConfigFeedback(undefined)
          try {
            await testLlmConnection(llmConfig, locale, controller.signal)
            controller.signal.throwIfAborted()
            saveLlmConnection(llmConfig)
            setIsLlmConnectionVerified(true)
            setLlmConfigFeedback({ tone: 'success', text: t('config.success') })
          } catch (error) {
            if (controller.signal.aborted) throw error
            clearLlmConnection()
            setIsLlmConnectionVerified(false)
            setLlmConfigFeedback({
              tone: 'error',
              text: error instanceof Error ? error.message : t('config.failed'),
            })
            throw error
          } finally {
            if (!controller.signal.aborted) setIsTestingLlmConfig(false)
          }
        }
        let contextWorld = worldRef.current
        let contextSnapshot = createWorldAiSnapshot(contextWorld, requestPlan.bricks, requestPlan.structures)
        let protagonist = contextWorld.scenarios
          .flatMap(scenarioTriggerActorIds)
          .map((actorId) => contextWorld.entities.find((entity) => entity.id === actorId))
          .find((entity) => Boolean(entity))
          ?? contextWorld.entities.find((entity) => entity.controller === 'player')
        let prospectiveRequest = buildTavernDirectorPrompt(
          contextSnapshot,
          playerText,
          [],
          locale,
          protagonist ? { id: protagonist.id, name: protagonist.name } : undefined,
        )
        const compactionResult = await compactTavernDirectorHistory({
          currentRequest: prospectiveRequest,
          signal: controller.signal,
        })
        contextWorld = worldRef.current
        contextSnapshot = createWorldAiSnapshot(contextWorld, requestPlan.bricks, requestPlan.structures)
        protagonist = contextWorld.scenarios
          .flatMap(scenarioTriggerActorIds)
          .map((actorId) => contextWorld.entities.find((entity) => entity.id === actorId))
          .find((entity) => Boolean(entity))
          ?? contextWorld.entities.find((entity) => entity.controller === 'player')
        prospectiveRequest = buildTavernDirectorPrompt(
          contextSnapshot,
          playerText,
          [],
          locale,
          protagonist ? { id: protagonist.id, name: protagonist.name } : undefined,
        )
        requestMessage = prospectiveRequest
        const directorMessages = buildDirectorMessages({
          systemPrompt: tavernDirectorSystemPrompt,
          memory: contextWorld.narrative.directorMemory,
          turns: contextWorld.narrative.directorTurns,
          currentRequest: requestMessage,
        })
        const streamResult = await requestLlmTextStream({
          config: llmConfig,
          messages: directorMessages,
          locale,
          signal: controller.signal,
          temperature: 0.65,
          maxTokens: 8_192,
          onDelta: (delta) => parser.push(delta),
          onReasoningDelta: (reasoningDelta) => onProgress({ reasoningDelta }),
        })
        responseMessage = streamResult.content
        contextStats = {
          messageCount: directorMessages.length,
          estimatedInputTokens: estimateDirectorMessagesTokens(directorMessages),
          rawTurnCount: getDirectorTurnsAfterMemory(
            contextWorld.narrative.directorTurns,
            contextWorld.narrative.directorMemory,
          ).length,
          memoryTurnCount: contextWorld.narrative.directorMemory?.sourceTurnCount ?? 0,
          ...(compactionResult.triggered ? { compactionTriggered: true } : {}),
          ...streamResult.usage,
          maxOutputTokens: streamResult.maxTokens,
          responseRetryCount: streamResult.retryCount,
          ...(streamResult.finishReason ? { finishReason: streamResult.finishReason } : {}),
        }
        aiTasks.usage(controller.signal, streamResult.usage?.outputTokens)
        aiTasks.phase(controller.signal, 'validating')
        validationIssues = parser.finish()
        streamFinished = true
        aiTasks.phase(controller.signal, 'executing')
        await sequenceRunner.drain()
        if (eventCount === 0) {
          throw new Error(locale === 'zh-CN' ? 'AI 没有返回可执行的剧情事件。' : 'The AI returned no usable story events.')
        }
        const playbackDeadline = performance.now() + tavernDirectorPlaybackTimeoutMs
        const playbackEntityIds = sequenceRunner.getEntityIds()
        const preservedDialogueSpeakerIds = lastDialogue
          && isWorldDirectorDialogueVisible(worldRef.current, lastDialogue.speakerId, lastDialogue.text)
          ? new Set([lastDialogue.speakerId])
          : new Set<string>()
        while (
          !controller.signal.aborted
          && !worldRef.current.paused
          && performance.now() < playbackDeadline
          && !isWorldDirectorPlaybackSettledIgnoringSpeech(
            worldRef.current,
            playbackEntityIds,
            preservedDialogueSpeakerIds,
          )
        ) {
          await new Promise((resolve) => window.setTimeout(resolve, 100))
        }
        if (
          !controller.signal.aborted
          && !worldRef.current.paused
          && playback.session.suspendedScenarioIds.length === 0
        ) {
          const scenarioWorld = advanceWorldScenarios(worldRef.current, { enableAi: llmConfigComplete, plan: planRef.current })
          if (scenarioWorld !== worldRef.current) {
            setWorld(scenarioWorld)
          }
          const scenarioDeadline = performance.now() + tavernScenarioDialogueTimeoutMs
          while (
            !controller.signal.aborted
            && !worldRef.current.paused
            && performance.now() < scenarioDeadline
            && worldRef.current.scenarios.some((scenario) => graphHasDialogueToken(scenario) || Boolean(graphPendingAi(scenario)))
          ) {
            await new Promise((resolve) => window.setTimeout(resolve, 100))
          }
        }
        controller.signal.throwIfAborted()
        return { requestMessage, responseMessage, contextStats, validationIssues }
      } finally {
        if (tavernDirectorAbortRef.current === controller) {
          tavernDirectorAbortRef.current = undefined
          setIsTavernDirectorThinking(false)
        }
        if (tavernDirectorPlaybackRef.current === playback) {
          tavernDirectorPlaybackRef.current = undefined
          const restoredWorld = finishWorldDirectorPlayback(worldRef.current, playback.session, {
            plan: planRef.current,
            enableAi: llmConfigComplete,
          })
          if (restoredWorld !== worldRef.current) {
            setWorld(restoredWorld)
          }
        }
      }
    })
  }, [aiTasks, compactTavernDirectorHistory, isLlmConnectionVerified, isTavernDirectorThinking, llmConfig, llmConfigComplete, locale, planRef, setIsLlmConnectionVerified, setIsTestingLlmConfig, setLlmConfigFeedback, setWorld, t, worldRef])

  const stopTavernDirector = useCallback(() => {
    tavernDirectorAbortRef.current?.abort()
  }, [])

  const replayTavernDirectorTurn = useCallback(async (turn: WorldDirectorTurn, targetEntryId?: string) => {
    if (!turn.checkpoint || isTavernDirectorThinking) return
    tavernDirectorAbortRef.current?.abort()
    const controller = new AbortController()
    tavernDirectorAbortRef.current = controller
    const restoredCheckpoint = restoreWorldDirectorCheckpoint(worldRef.current, turn.checkpoint)
    const restoredWorld = {
      ...restoredCheckpoint,
      narrative: {
        ...restoredCheckpoint.narrative,
        directorTurns: [...restoredCheckpoint.narrative.directorTurns, turn].slice(-100),
      },
    }
    const playbackStart = beginWorldDirectorPlayback(restoredWorld)
    const playback = {
      controller,
      session: playbackStart.session,
      simulationStarted: false,
    }
    tavernDirectorPlaybackRef.current = playback

    setWorld(playbackStart.world)
    setIsTavernDirectorThinking(true)

    const playableEntries = getWorldDirectorReplayEntries(turn, targetEntryId)
    const lastDialogueIndex = playableEntries.findLastIndex((entry) => entry.type === 'dialogue')
    const lastDialogue = lastDialogueIndex >= 0 && playableEntries[lastDialogueIndex].type === 'dialogue'
      ? playableEntries[lastDialogueIndex]
      : undefined
    let replayedTargetEntry: WorldDirectorTurn['entries'][number] | undefined
    const sequenceRunner = createWorldDirectorSequenceRunner({
      getWorld: () => worldRef.current,
      setWorld: (nextWorld) => {
        if (controller.signal.aborted) return
        setWorld(nextWorld)
      },
      readPlan: () => planRef.current,
      signal: controller.signal,
      timeoutMs: tavernDirectorPlaybackTimeoutMs,
      onSimulationStartedChange: (started) => {
        playback.simulationStarted = started
      },
    })

    try {
      for (let index = 0; index < playableEntries.length; index += 1) {
        if (controller.signal.aborted) break
        const entry = playableEntries[index]
        const replayedEntry = await sequenceRunner.enqueue(entry, {
          id: entry.id,
          finishDialogueWhenVisible: () => index === lastDialogueIndex,
        })
        const isTargetEntry = entry.id === targetEntryId
        if (isTargetEntry && replayedEntry) replayedTargetEntry = replayedEntry
        if (sequenceRunner.isBlocked()) break
      }

      const playbackEntityIds = sequenceRunner.getEntityIds()
      const preservedDialogueSpeakerIds = lastDialogue
        && isWorldDirectorDialogueVisible(worldRef.current, lastDialogue.speakerId, lastDialogue.text)
        ? new Set([lastDialogue.speakerId])
        : new Set<string>()
      const playbackDeadline = performance.now() + tavernDirectorPlaybackTimeoutMs
      while (
        !controller.signal.aborted
        && !worldRef.current.paused
        && performance.now() < playbackDeadline
        && !isWorldDirectorPlaybackSettledIgnoringSpeech(
          worldRef.current,
          playbackEntityIds,
          preservedDialogueSpeakerIds,
        )
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 100))
      }
      if (replayedTargetEntry && !controller.signal.aborted) {
        const updatedWorld = replaceWorldDirectorTurnEntry(
          worldRef.current,
          turn.id,
          replayedTargetEntry,
        )
        setWorld(updatedWorld)
      }
    } finally {
      if (tavernDirectorAbortRef.current === controller) {
        tavernDirectorAbortRef.current = undefined
        setIsTavernDirectorThinking(false)
      }
      if (tavernDirectorPlaybackRef.current === playback) {
        tavernDirectorPlaybackRef.current = undefined
        const restoredAfterReplay = finishWorldDirectorPlayback(worldRef.current, playback.session, {
          plan: planRef.current,
          enableAi: llmConfigComplete,
        })
        if (restoredAfterReplay !== worldRef.current) {
          setWorld(restoredAfterReplay)
        }
      }
    }
  }, [isTavernDirectorThinking, llmConfigComplete, planRef, setWorld, worldRef])

  const directorCommitEpoch = workspaceSession.getEpoch()
  const commitTavernDirectorTurn = useCallback((turn: WorldDirectorTurn) => {
    workspaceSession.commitDirectorTurn(directorCommitEpoch, turn)
  }, [directorCommitEpoch, workspaceSession])

  const clearTavernHistory = useCallback(() => {
    setWorld((current) => ({
      ...current,
      events: [],
      narrative: { processedEventIds: [], memoriesByEntityId: {}, cluesByEntityId: {}, relationshipsByEntityId: {}, stories: [], directorTurns: [] },
    }))
  }, [setWorld])

  return {
    isTavernAiThinking,
    isTavernDirectorThinking,
    tavernAiAbortRef,
    tavernDirectorAbortRef,
    tavernDirectorPlaybackRef,
    abortAllTavernTasks,
    generateTavernStory,
    runTavernActivity,
    runAiTavernActivity,
    compactTavernDirectorHistory,
    runTavernDirectorTurn,
    stopTavernDirector,
    replayTavernDirectorTurn,
    commitTavernDirectorTurn,
    clearTavernHistory,
  }
}
