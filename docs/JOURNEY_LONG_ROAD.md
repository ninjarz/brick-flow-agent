# 长路西行 / Journey to the West: The Long Road

Long Road is the only built-in Journey to the West campaign in World Scenes.
Its canonical link uses `?scenario=scenario-journey-west-long-road`. Existing
`?scenario=scenario-journey-west-flaming-mountain` links open the same campaign.

Built-in play progress for the former map is not resumed over the new map.
Existing editor projects, imported scene files and other campaigns' progress
are not replaced. The old Journey builder remains an authoring fixture and an
input to Long Road, not a separate gallery entry.

## Authoring districts

`createJourneyWestLongRoadScenario` combines the core Journey map with 13
authored districts. The full factory in `src/data/worldScenarios.ts` mounts
landmarks such as the temple precinct, Mount Meru ascent, and Moyun vault, and
adds the side chapters.

- Builders return local bricks, structures, steps, routes, and named anchors.
  Use stable IDs and keep roof IDs inside their owning group.
- Use `placeLongRoadDistrict` to obtain anchors in the assembled map.
  The scene importer then translates coordinates and remaps instance IDs;
  import through `startWorldScenario` or `addWorldScenario`.
- Keep gated crossings and isolated regions intact. Verify actual walkability
  in both directions rather than just checking a line on the map.

The Long Road tests check district joins and story progression after import,
including the western epilogue. The gallery and shared link should lead to
the same playable map.
