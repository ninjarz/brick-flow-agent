import { ScenarioHistoryButtons } from './ScenarioHistoryButtons'
import { describe, expect, it, vi } from 'vitest'
import { createElement, type KeyboardEvent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { graphHistoryCommand, graphHistoryKey, inspectorWidth } from './ScenarioStudioControls'

describe('story graph studio controls', () => {
  it('keeps both minimum widths or switches to the compact overlay', () => {
    expect(inspectorWidth(731, 356)).toBe(null)
    expect(inspectorWidth(732, 356)).toBe(320)
    expect(inspectorWidth(1000, 299)).toBe(320)
    expect(inspectorWidth(1000, 999)).toBe(588)
    expect(inspectorWidth(1000, 424)).toBe(424)
  })
  it('maps platform undo/redo without ordinary keys or alt shortcuts', () => {
    expect(graphHistoryCommand('Z', true, false, false)).toBe('undo')
    expect(graphHistoryCommand('Z', true, true, false)).toBe('redo')
    expect(graphHistoryCommand('y', true, false, false)).toBe('redo')
    expect(graphHistoryCommand('z', false, false, false)).toBeUndefined()
    expect(graphHistoryCommand('z', true, false, true)).toBeUndefined()
  })
  it('leaves text input alone, handles the graph canvas, and reflects availability', () => {
    class Target { constructor(private text: boolean) {} closest() { return this.text } }
    vi.stubGlobal('Element', Target)
    try {
      const history = { undo: vi.fn(), redo: vi.fn(), canUndo:true, canRedo:false }
      const event = (text: boolean) => ({target:new Target(text), nativeEvent:{}, key:'z', ctrlKey:true, preventDefault:vi.fn(),stopPropagation:vi.fn()}) as unknown as KeyboardEvent
      graphHistoryKey(event(true),history)
      expect(history.undo).not.toHaveBeenCalled()
      graphHistoryKey(event(false),history)
      expect(history.undo).toHaveBeenCalledTimes(1)
      const html = renderToStaticMarkup(createElement(ScenarioHistoryButtons,{history,zh:true}))
      expect(html).toContain('aria-label="撤销"')
      expect(html).toContain('aria-label="重做" disabled=""')
    } finally { vi.unstubAllGlobals() }
  })
})
