# 长路西行 / The Long Road — integration map

**Opt-in fourfold candidate; see the [actual integration and QA record](reviews/JOURNEY_LONG_ROAD_SPRINT.zh.md).**
Below preserves the original planning reservations and acceptance checklist, not the shipped placement list. The release criterion is a causal journey through playable places, not a high brick count. This manifest is
in authoring coordinates (stud units, east +x, south +z). All bounds are half-open.
Never count blank bounding space as gameplay.

## Install without changing existing work

- Base `8d6d6c8`: 7,910 authored pieces. The ridge platform in `8745993` adds
  40 (7,950). Both have 19 groups including mechanisms, 20 actors and six
  storylines. The original expanded map remains `scenario-journey-west-flaming-mountain`.
  Classic remains separate. Do not write into either, a custom project or a save.
- `src/data/journeyWestLongRoad.ts` exports `LONG_ROAD_ID` =
  `scenario-journey-west-long-road`. Supply explicit builders only after their
  local tests pass. Example composition, not a registration:

  ```ts
  const asset = createJourneyWestLongRoadScenario(locale, {
    market: buildPilgrimMarket, refuge: buildJourneyWestRefuge,
  })
  ```

  One wing can be omitted. An empty edition is rejected. Builders take a
  boolean `zh` and return local `{bricks, structures, steps, routes, anchors}`.
  Use globally distinct, stable prefixes for pieces, steps and structures.
  Keep roof IDs inside the owning group. Each anchor is a named SceneCheckpoint
  with a real floor y. The entry is always local (0,.4,0); routes are arrays
  of orthogonal checkpoints. No shared sequence counters, Y offsets or clones.
- To bind a story location use `placeLongRoadDistrict(slot, local).anchors` by
  ID, never by ordinal. That function also translates routes. The import step
  then moves *all* coordinates again and remaps structure, entity and story IDs.
  Use `startWorldScenario` or `addWorldScenario`; do not manually repair IDs.
  On a live scene use the imported area shape or derive dx/dz from a fixed
  imported reference, not the protagonist after the player has started walking.
  Area IDs and node IDs are retained within their own scripts. Runtime asset IDs
  must all be the new ID. Keep `xy-journey-west` as the campaign display key:
  the importer appends an instance-specific suffix for isolation.
- At release, wire a **lazy opt-in** in `worldScenarios.ts` and the selected
  direct link; avoid building a second full Journey every time the catalog
  opens. Check the ID filters for spatial bodies in `App.tsx`, nameplates in
  `worldSettings.ts`, landmarks in `sceneLandmarks.ts`, and reset/reopen.
  No migration or automatic replacement of already edited assets.

## Seams and stage directions

|Region|Footprint x × z|Connections and story staging|
|---|---|---|
|Original protected core|[-64,132) × [-62,50)|Keep temple (42,-26), ridge (40,0), Black Pine (22,0), shrine (10,0), Banana gate (12,13), Bull (20,-14), Moon-Wave cell (43,29). The temple shortcut must remain.|
|Market, local [0,80) × [-28,28)|[132,212) × [-52,4)|The tea pavilion **back wall** blocks a straight exit. Use Lotus (84,-35) → pine turn (115,-35) → (115,-24) → (132,-24). Five plates close the seam. The original lantern limits this approach to two studs; the market's own avenue is wider. North/south (172,-52)/(172,4), east (212,-24).|
|Refuge, local [-96,0) × [-46,46)|[-144,-48) × [-47,45)|Approach from (-34,0) via (-34,-1) to (-48,-1). Leave the eastern 12 studs clear outside the road: Meru foothills reach x=-54. Spring north, inn and market south, west exit (-144,-1).|
|Original gate and islands|x[-14,-2); gate x[-10,-6) z[-6,6)|No bridge across the fire line. Keep Huaguo (8,-28) and Meru (-34,-28) enclosed even after both doors open. Never walk from the refuge onto Meru.|
|Possible outer envelope|[-164,228) × [-118,106)|392 × 224 = 87,808 sq studs, four times the authored envelope 196 × 112. This is a planning limit, **not** a claim of filled area. Do not expand z beyond the core until both fire shoulders reach the new limits.|

All following placements are **reservations**, not new quest triggers. Do not
reference them from the graph before a district is mounted and its exact floor
is verified. Use a short inset for NPCs, leaving at least two studs clear at
each turn. In dialogue use explicit listeners and keep both actors in the area
until speech starts. Cancel on exit. Do not make walkers wait for stale events.

|Chapter / work package|Reserved rectangle or join|Budget (pieces)|Playable loop, character and consequence|
|---|---|---:|---|
|I 晨钟集|Market above|2,300|At the ink shop or well (180,.4,-9) ask the apprentice why the posted notice is incomplete. An optional walk to the bell (182,2,-40) reveals how many strokes are missing. Let the player return to the original shortcut without accepting.|
|I 晒经坡|[132,228) × [-118,-52)|2,800|Wind racks and a contour stair from (172,-52) loop to a damaged archive. Meet a copyist near (184,-74). Compare the half sheet with the ink shop; do not reveal the disguised visitor by name.|
|II 断绳渡|[116,228) × [4,50)|2,600|From (172,4) take the ferry quay or dry ford to the orchard's southeast shoulder. A ferryman near (160,22) recognises the red knot, unlocking an extra question at the inn, not an automatic conviction.|
|II 松风关|[-2,132) × [-118,-62)|3,100|A charcoal track and high pass reunite at (132,-84). A woodcutter near (98,-80) remembers a song. A second witness contradicts the notice. A wrong inference must still lead back to Tang, never strand the party in an enclave.|
|III 照月河|[-2,116) × [50,106)|3,300|Connect from the riverside by the east bypass, not through the locked cell. Lantern maker near (72,64) teaches how to reflect a signal. Risk the front guard or circle the reeds; never open the cell before the rescue state allows it.|
|III 伏流驿|[116,228) × [50,106)|2,400|Meet the boatman's family near (138,74). Follow the dry channel back to the quay, or carry the lamp to the reeds at (116,66). A lost item has a return route, not a teleport.|
|IV 火脊南北|[-14,-2) × ([-118,-62) ∪ [50,106))|1,490|Seal the ridge first. Add distinct cold ash and active vent silhouettes with viewing spurs on their own sides only. These are terrain and sight lines, not a duplicate pass or a traversable bridge.|
|V 甘霖驿|Refuge above|1,800|After the fan gate, the spring (-98,4,-33) and the inn (-74,.4,22) offer two routes: fill the jars first or share tea while the rain starts. A keeper steps off the bridge to receive the news.|
|V 引水台|[-164,-14) × [-118,-47)|2,300|Build a contour canal north of the spring. A mason near (-110,-74) opens a sluice after the decision. Channel water towards the refugees or return via the east spillway. No Meru access.|
|V 西行田|[-164,-14) × [45,106)|1,600|The innkeeper's family near (-92,68) reacts to the earlier choice. Follow low stone bunds or the ox path back to the refuge. One branch marks the land green; the other keeps the shared meal visible.|

The additions sum to **23,690**, a movable ceiling towards 31,640 (= 4 × 7,910)
including the 7,950 core. Reassign unused budget to meaningful destinations.
Do not pad it with repeated walls, tiny substitute plates or scenes loaded
off-stage. Count authored pieces (including hidden mechanisms), active pieces,
walkable districts and traversed route length separately.

## Original quest splice plan (historical)

This was the early graph checklist. The landed branches and their test status are recorded separately in the integration and QA record.

1. Keep the six existing lines and all four outcomes. Insert optional district
   cases only in a fresh Long Road graph. No mutation of the old builder.
   E.g. a leaf from `xy-m1` can invite the player to ring the bell; missing
   the clue must never deadlock the approach to White Bone Ridge.
2. The evidence route changes a question or a later response, not the
   disguised actor's name. At the ridge both participants must still be in
   range. Banishment, recall and Moon-Wave rescue remain possible.
3. The refuge is **not** a post-halt storyline. `xy-m12` requires Tang's
   `xy-clue-true-fan` AND a completed Bull King `xy-s5-5`. Gate the west
   chapter on that runtime success, not proximity alone. Before
   `xy-m12-root-story` / `xy-m12-united-story`, wait for the crossing if the
   player accepts the detour. Branch back to the matching ending and halt
   once. Keep a direct exit. Never queue two actors for the same point.
4. On a rerun observe meaningful different dialogue, world changes or
   journal text from each choice. Restore each pending wait, timed dialogue,
   player-control handoff and ending after save/reopen.

## Required evidence before promotion

- Run `vitest run src/data/journeyWestLongRoad.test.ts`. The combined tests use
  both real districts, an imported plan and a seeded last wait. They generate the
  area entry through simulation, not a synthetic matching event. Neither
  this nor a route trace is an end-to-end playthrough.
- For **real** builders run both directions of every path before and after
  import, with 4.8/5.5 high actors, no jumping. Check nonoverlapping joins,
  supported geometry, distinct roof groups, no duplicate IDs, standable cast,
  alternate entry, fire locked/open, Banana locked/open and isolated enclaves.
  The engine includes outside ground; a BFS clipped to authored bounds cannot
  prove that the player cannot walk around the mountains. Test that visiting
  the western district early does not advance its story.
- Exercise both successful endings and both bad outcomes, dialogue listeners,
  side quests, reload and reset in the engine, then verify the production
  browser build. Report each separately. Record cold first usable / detailed,
  requests, bytes, draw calls, triangles, time per frame and peak heap with
  renderer, viewport and camera held constant. A cloud renderer is not a Mac.
