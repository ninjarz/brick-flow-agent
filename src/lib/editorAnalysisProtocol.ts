import type { BuildManual, ManualLocale } from './manualSerializer'
import type { StructuralCell } from './structuralGrid'
import type { HorizontalDropPoint } from './brickGroupPlacement'
import type { BrickBounds } from './ldrawBounds'
import type { BuildPlanIssue } from './planUtils'
import type { StabilityAnalysis } from './stabilityAnalysis'
import type { BuildPlan, PlacedBrick } from '../types/bricks'
import type { finalizeGeneratedPlan } from './generatedPlanValidation'
export type EditorAnalysisRequest = {
  requestId: number
  revision: number
  bricks: PlacedBrick[]
  geometry: Array<{ brickId: string; partNumber: string; bounds?: BrickBounds; cells?: StructuralCell[] }>
  plan?: BuildPlan
  manualLocale?: ManualLocale
  stability?: boolean
  finalizeGeneration?: boolean
  transform?: { sourceIds: string[]; next: PlacedBrick[]; reposition: boolean; steps?: Array<{ xStud?: number; yStud?: number; zStud?: number }> }
  drop?: { version: number; anchorId: string; point: HorizontalDropPoint; source?: PlacedBrick[]; geometry?: EditorAnalysisRequest['geometry'] }
}
export type EditorAnalysisResult = { manual?: BuildManual; manualPlan?: BuildPlan; transformedBricks?: PlacedBrick[]; supported: Map<string, boolean>; issues?: BuildPlanIssue[]; stability?: StabilityAnalysis; dropBricks?: PlacedBrick[]; connectedComponents?: string[][]; finalizedGeneration?: ReturnType<typeof finalizeGeneratedPlan> }
export type EditorAnalysisResponse = { requestId: number } & (
  { type: 'result'; result: EditorAnalysisResult } | { type: 'error'; message: string }
)
