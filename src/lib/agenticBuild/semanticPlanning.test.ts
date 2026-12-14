import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LlmConfig } from '../../types/bricks'
import { requestLlmJsonContent } from '../llmGenerator'
import { getBlockingBuildPlanIssues, validateBuildPlan } from '../planUtils'
import { buildManualPrompt, generateAgenticBuildPlan } from './loop'

vi.mock('../llmGenerator', () => ({
  modelReasonsWhenDisabled: () => false,
  requestLlmJsonContent: vi.fn(),
}))

const request = vi.mocked(requestLlmJsonContent)
const config: LlmConfig = {
  endpoint: 'https://example.test/chat', apiKey: 'unused', modelName: 'fixture',
  requestMode: 'direct', enableThinking: false, autoRepair: true,
}
const legacyManual = {
  subject: 'other', title: 'Robot', foundation: 'freestanding',
  components: [{ name: 'Feet', goal: 'Build a base foot.' }],
}
const reply = (value: unknown) => request.mockResolvedValueOnce(JSON.stringify(value))

beforeEach(() => request.mockReset())

describe('semantic selection in the existing AI build flow', () => {
  it('uses one model decision and returns a ready-to-validate building without per-brick model calls', async () => {
    reply({ semanticArchitecture: { intent: 'pavilion', scale: 'compact', palette: 'jade' } })
    const onProgress = vi.fn()
    const onComponentVerified = vi.fn()
    const prompt = '一座小巧的青瓦凉亭'
    const plan = await generateAgenticBuildPlan({ prompt, config, onProgress, onComponentVerified })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][0].userPrompt).toContain('pavilion')
    expect(plan).toMatchObject({ source: 'llm', prompt })
    expect(plan.bricks.length).toBeGreaterThan(10)
    expect(getBlockingBuildPlanIssues(validateBuildPlan(plan))).toEqual([])
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(plan)
    expect(onComponentVerified).toHaveBeenCalledExactlyOnceWith(plan.bricks.map(brick => brick.id))
  })

  it('asks for a corrected planner response rather than substituting for an unknown intent', async () => {
    reply({ semanticArchitecture: { intent: 'unknown-recipe' } })
    reply(legacyManual)
    reply({ action: 'place', done: true, items: [{ brickId: 'brick-1x1', color: 'red', x: 0, z: 0 }] })
    const plan = await generateAgenticBuildPlan({ prompt: 'Robot', config, detailTurns: 0 })
    expect(request.mock.calls[1][0].userPrompt).toContain('Your previous reply was unusable')
    expect(plan.bricks).toHaveLength(1)
  })

  it('keeps image-reference inputs in the reference-aware flow even if the model proposes a recipe', async () => {
    expect(buildManualPrompt('Reproduce this reference', true)).not.toContain('semanticArchitecture')
    reply({ semanticArchitecture: { intent: 'pavilion' } })
    reply(legacyManual)
    reply({ action: 'place', done: true, items: [{ brickId: 'brick-1x1', color: 'red', x: 0, z: 0 }] })
    await generateAgenticBuildPlan({ prompt: 'Reproduce this reference', config, imageDataUrl: 'data:image/png;base64,AA==', detailTurns: 0 })
    expect(request.mock.calls[1][0].userPrompt).toContain('regular build manual for image references')
    expect(request.mock.calls[1][0].images).toEqual(['data:image/png;base64,AA=='])
  })

  it('does not emit or validate a candidate if generation was cancelled during the planner call', async () => {
    const controller = new AbortController()
    const onProgress = vi.fn()
    request.mockImplementationOnce(async () => {
      controller.abort()
      return JSON.stringify({ semanticArchitecture: { intent: 'pavilion' } })
    })
    await expect(generateAgenticBuildPlan({ prompt: '凉亭', config, signal: controller.signal, onProgress })).rejects.toThrow()
    expect(onProgress).not.toHaveBeenCalled()
  })
})
