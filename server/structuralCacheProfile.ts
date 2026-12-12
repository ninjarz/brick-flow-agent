/**
 * Delivery hints only, profiled on the expanded Journey and Odyssey maps.
 * Chunk 0 is already a compact starter kit; leave it intact for small builds.
 * Group shared shapes next, then map-specific shapes. New or unlisted moulds
 * still use their exact original records via the ordinary cold groups.
 */
export const structuralHotGroups = [
  // Both routes
  [
    'cone-1x1-stop', 'plate-4x10', 'tile-2x2', 'plate-2x10', 'brick-round-1x1',
    'plate-4x4', 'plate-6x8', 'plate-4x8', 'brick-round-2x2-axle', 'slope-2x4',
    'brick-1x6', 'brick-2x8', 'hogwarts-ldraw-2343', 'hogwarts-ldraw-30136',
    'hogwarts-ldraw-38317', 'hogwarts-ldraw-6082', 'hogwarts-ldraw-6143',
    'hogwarts-ldraw-90398', 'hogwarts-ldraw-92950', 'plate-2x3', 'hogwarts-ldraw-2445',
  ],
  // Journey
  [
    'slope-2x2x3', 'hogwarts-ldraw-15082',
    'hogwarts-ldraw-2456', 'hogwarts-ldraw-2877', 'hogwarts-ldraw-3062b',
    'hogwarts-ldraw-3678b', 'hogwarts-ldraw-4742', 'hogwarts-ldraw-47543',
  ],
  // Odyssey
  [
    'brick-curved-top-2x2', 'plate-6x12', 'plate-1x8', 'brick-round-2x2-axle-grille',
    'plate-8x16', 'plate-1x3', 'plate-1x6', 'plate-round-2x2-axle', 'hogwarts-ldraw-23996',
    'hogwarts-ldraw-2453b', 'hogwarts-ldraw-2454b', 'hogwarts-ldraw-3008',
    'hogwarts-ldraw-3023b', 'hogwarts-ldraw-3068b', 'hogwarts-ldraw-4282',
    'hogwarts-ldraw-59349', 'hogwarts-ldraw-60808', 'hogwarts-ldraw-6112',
    'tile-1x4', 'hogwarts-ldraw-6111', 'hogwarts-ldraw-18838', 'hogwarts-ldraw-22886', 'plate-1x10',
  ],
]
