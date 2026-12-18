export {
  ARCH_BRICK_H,
  ARCH_PLATE_H,
  ArchitectureBuilder,
  type ArchitecturePlaceOptions,
  type ArchitectureTag,
  type PillarSpec,
  type StairsSpec,
  type WallOpening,
  type WallSegmentSpec,
} from './builder'
export {
  buildChineseGableRoof,
  buildVaultedCaveRoof,
  slopeFacingRotation,
  type ChineseGableRoofSpec,
  type VaultedCaveRoofSpec,
} from './roofs'
export { createAutoRoofCutawayQuery, getAutoHiddenRoofBrickIds, type AutoRoofCutawayOptions } from './roofCutaway'
