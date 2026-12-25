import type { BrickColor, BuildPlan, BuildStep } from '../../types/bricks'
import {
  ARCH_BRICK_H as H,
  ARCH_PLATE_H as P,
  ArchitectureBuilder,
  buildChineseGableRoof,
  buildScreenWall,
  type ArchitectureTag,
} from '../brickArchitecture'
import { parseSemanticSpec, semanticCatalog, type SemanticIntent, type SemanticPalette, type SemanticScale } from './catalog'

export * from './catalog'

type Materials = Record<'floor' | 'column' | 'wall' | 'beam' | 'tile' | 'trim' | 'glass', BrickColor>

const materials: Record<SemanticPalette, Materials> = {
  vermilion: { floor: 'gray', column: 'red', wall: 'tan', beam: 'brown', tile: 'dark-gray', trim: 'yellow', glass: 'trans-yellow' },
  jade: { floor: 'tan', column: 'brown', wall: 'white', beam: 'black', tile: 'green', trim: 'tan', glass: 'trans-cyan' },
  sandstone: { floor: 'tan', column: 'tan', wall: 'tan', beam: 'brown', tile: 'red', trim: 'white', glass: 'trans-blue' },
}

// Width and depth are in studs. The last dimension counts full-height brick
// courses above a low, two-plate, interlocked foundation. Front is +Z.
type Dimensions = [width: number, depth: number, courses: number]
const dimensions: Record<SemanticIntent, Record<SemanticScale, Dimensions>> = {
  pavilion: { compact: [12, 10, 6], standard: [16, 12, 7], grand: [20, 14, 8] },
  gate: { compact: [20, 8, 8], standard: [24, 8, 9], grand: [28, 10, 10] },
  hall: { compact: [16, 12, 8], standard: [20, 16, 9], grand: [24, 20, 10] },
  watchtower: { compact: [12, 12, 8], standard: [14, 14, 10], grand: [16, 16, 12] },
  teahouse: { compact: [14, 12, 6], standard: [16, 14, 7], grand: [20, 16, 8] },
  courtyard: { compact: [18, 12, 6], standard: [22, 14, 7], grand: [26, 16, 8] },
}

const floorY = 2 * P

/** Pure local compiler. No generated code, unbounded dimensions or per-brick model input.
 * The builder catches overlaps here; the full palette × scale matrix is checked against
 * the editor's asynchronous LDraw geometry in the library's tests. */
export const compileArchitecture = (input: unknown): BuildPlan => {
  const { intent, scale, palette } = parseSemanticSpec(input)
  const entry = semanticCatalog.find(item => item.id === intent)!
  const [w, d, courses] = dimensions[intent][scale]
  const c = materials[palette]
  const id = `semantic-${intent}-${scale}-${palette}`
  // Brick IDs repeat in the manual, structure and cutaway lists. Keep them
  // short for tool responses; the matrix test checks uniqueness across specs.
  const b = new ArchitectureBuilder(`s${intent[0]}${scale[0]}${palette[0]}`)
  const steps: BuildStep[] = []
  const step = (title: string, description: string, build: () => void) => {
    const start = b.bricks.length
    build()
    steps.push({
      id: `${id}-step-${steps.length + 1}`, title, description,
      brickIds: b.bricks.slice(start).map(brick => brick.id),
    })
  }

  const posts = (xInset: number, y0: number, height: number, tag: ArchitectureTag = 'pillar') => {
    for (const x of [xInset, w - xInset - 2]) {
      for (const z of [1, d - 3]) {
        b.pillar({ x, z, y0, courses: height, color: c.column, baseColor: c.beam, capitalColor: c.trim, tag })
      }
    }
  }

  const roof = (x0: number, x1: number, inset: number, yBase: number, lanterns = false) => {
    buildChineseGableRoof(b, {
      x0, x1, z0: inset, z1: d - inset, yBase,
      ridgeAxis: intent === 'watchtower' ? 'z' : 'x',
      roofColor: c.tile, trimColor: c.trim, gableColor: c.wall,
      beamColor: c.beam, drumGlazeColor: c.glass, doubleEave: intent === 'hall',
      lanternPositions: lanterns ? [x0 + 1, x1 - 2].map(x => ({
        x, z: d - 1, dropCourses: 2, glowColor: 'trans-orange', frameColor: c.column,
      })) : [],
    })
  }

  const room = (inset: number, door: number) => {
    const wall = {
      y0: floorY, courses,
      color: (_pos: number, layer: number) => layer === 0 || layer === courses - 1 ? c.beam : c.wall,
    }
    b.wallSegment({ ...wall, axis: 'x', fixed: inset, from: inset, to: w - inset })
    b.wallSegment({
      ...wall, axis: 'x', fixed: d - inset - 2, from: inset, to: w - inset,
      openings: [{ from: (w - door) / 2, to: (w + door) / 2, yStart: floorY, yEnd: floorY + 6 * H }],
    })
    const halfWindow = intent === 'hall' ? 2 : 1
    for (const x of [inset, w - inset - 2]) {
      b.wallSegment({
        ...wall, axis: 'z', fixed: x, from: inset + 2, to: d - inset - 2,
        openings: [{
          from: d / 2 - halfWindow, to: d / 2 + halfWindow,
          yStart: floorY + 2 * H, yEnd: floorY + 5 * H, glazeColor: c.glass,
        }],
      })
    }
  }

  step('台基 · Foundation', `交错铺设双层底板。Cross-bond a ${w} × ${d} stud deck.`, () =>
    b.spanningDeck(0, w, 0, d, 0, c.floor, { tag: 'floor' }))

  const top = floorY + courses * H
  switch (intent) {
    case 'pavilion':
      step('立柱 · Columns', '立四角柱，留出中庭。Keep the central bay open.', () => posts(1, floorY, courses))
      step('坐凳和侧栏 · Seating', '沿后檐设凳，左右设低栏。Fit a rear bench and two side rails.', () => {
        b.wallSegment({ axis: 'x', fixed: 1, from: 3, to: w - 3, y0: floorY, courses: 1, color: c.beam, tag: 'interior' })
        b.plateFloor(3, w - 3, 1, 3, floorY + H, c.trim, { tag: 'interior' })
        for (const x of [1, w - 2]) {
          b.wallSegment({ axis: 'z', fixed: x, from: 3, to: d - 3, y0: floorY, courses: 1, thickness: 1, color: c.column })
        }
      })
      step('亭顶 · Canopy', '铺瓦封脊，檐下挂灯。Cap the ridge and hang two lanterns.', () => roof(0, w, 0, top, true))
      break
    case 'gate': {
      const wing = (w - 12) / 2
      step('门柱和翼墙 · Portal', '两侧砌矮墙，中间留六格。Flank the six-stud clear passage with low walls.', () => {
        posts(wing + 1, floorY, courses)
        for (const x of [0, w - wing]) {
          b.wallSegment({
            axis: 'x', fixed: d / 2 - 1, from: x, to: x + wing, y0: floorY, courses: courses - 3,
            color: (_pos, layer) => layer === 0 || layer === courses - 4 ? c.column : c.wall,
          })
        }
      })
      step('双翼 · Side roofs', '先搭左右低檐。Build the two lower gables.', () => {
        roof(0, wing, 1, top - 3 * H)
        roof(w - wing, w, 1, top - 3 * H)
      })
      step('正门 · Crown', '升起中央屋顶。Raise the central gate roof.', () => roof(wing, w - wing, 0, top, true))
      break
    }
    case 'hall':
      step('殿墙 · Enclosure', '正中开门，侧墙嵌窗。Leave a central door and glaze the side windows.', () => room(1, 6))
      step('案台 · Table', '案台靠后，留出中轴。Set the table against the back wall.', () => {
        for (const x of [w / 2 - 3, w / 2 + 1]) {
          b.pillar({ x, z: 3, y0: floorY, courses: 1, color: c.column, tag: 'interior' })
        }
        b.place('plate-2x8', c.beam, w / 2 - 4, floorY + H, 3, 0, { tag: 'interior' })
        for (const x of [w / 2 - 3, w / 2 + 2]) {
          b.place('round-1x1-plate', c.trim, x, floorY + H + P, 4, 0, { tag: 'interior' })
        }
      })
      step('殿顶 · Tiled roof', '交错铺梁，再搭檐口与屋脊。Cross-bond the ceiling before fitting the eaves and ridge.', () => roof(0, w, 0, top, true))
      break
    case 'watchtower': {
      step('岗房 · Guard room', '砌厚墙，留门和窄窗。Leave a door and narrow side windows.', () => room(1, 4))
      // Peel off the entire non-playable upper story in top-down mode.
      const galleryY = top + 2 * P
      step('挑廊 · Lookout', '顶板向外挑出，围以矮栏。Project a balcony with low parapets.', () => {
        b.spanningDeck(0, w, 0, d, top, c.beam, { tag: 'roof' })
        posts(1, galleryY, 4, 'roof')
        for (const fixed of [0, w - 1]) {
          for (const axis of ['x', 'z'] as const) {
            b.wallSegment({ axis, fixed, from: 1, to: w - 1, thickness: 1, y0: galleryY, courses: 1, color: c.trim, tag: 'roof' })
          }
        }
      })
      step('楼顶 · Tower roof', '沿纵轴封脊。Run the ridge from front to back.', () => roof(0, w, 0, galleryY + 4 * H))
      break
    }
    case 'teahouse': {
      step('立柱与借景照壁 · Pillars & screen wall', '立四角柱并在后檐砌筑漏窗照壁。Raise four corner posts and frame a rear viewing aperture.', () => {
        posts(1, floorY, courses)
        buildScreenWall(b, {
          axis: 'x',
          fixed: 1,
          from: 3,
          to: w - 3,
          y0: floorY,
          courses: Math.max(3, courses - 2),
          baseColor: c.beam,
          wallColor: c.wall,
          copingColor: c.tile,
          window: { from: w / 2 - 2, to: w / 2 + 2, yOffset: 1, heightCourses: 2 },
        })
      })
      step('临水矮栏与茶案 · Veranda rails', '左右设临水低栏，侧畔置茶几，正中通透。Add side balustrades and a side tea table.', () => {
        for (const x of [1, w - 2]) {
          b.wallSegment({ axis: 'z', fixed: x, from: 3, to: d - 3, y0: floorY, courses: 1, thickness: 1, color: c.column })
        }
        b.place('brick-2x2', c.beam, 2, floorY, 4, 0, { tag: 'interior' })
        b.place('plate-2x4', c.trim, 2, floorY + H, 4, 1, { tag: 'interior' })
      })
      step('阁顶与檐灯 · Teahouse roof', '铺瓦封脊，前檐悬双灯。Cap the eaves and hang twin front lanterns.', () => roof(0, w, 0, top, true))
      break
    }
    case 'courtyard': {
      step('游廊立柱与中轴照壁 · Cloister frame', '立廊柱并在后院正中设借景漏窗照壁。Frame the cloister bays with a central screen wall.', () => {
        posts(1, floorY, courses)
        buildScreenWall(b, {
          axis: 'x',
          fixed: 1,
          from: 3,
          to: w - 3,
          y0: floorY,
          courses: Math.max(3, courses - 2),
          baseColor: c.beam,
          wallColor: c.wall,
          copingColor: c.tile,
          window: { from: w / 2 - 2, to: w / 2 + 2, yOffset: 1, heightCourses: 2 },
        })
      })
      step('两侧花窗廊墙 · Glazed side galleries', '东西设带窗游廊墙体，正面完全敞开。Enclose the side galleries with glazed windows.', () => {
        const wall = {
          y0: floorY,
          courses,
          color: (_pos: number, layer: number) => (layer === 0 || layer === courses - 1 ? c.beam : c.wall),
        }
        for (const x of [1, w - 3]) {
          b.wallSegment({
            ...wall,
            axis: 'z',
            fixed: x,
            from: 3,
            to: d - 3,
            openings: [{
              from: d / 2 - 2,
              to: d / 2 + 2,
              yStart: floorY + 2 * H,
              yEnd: floorY + Math.min(courses - 1, 5) * H,
              glazeColor: c.glass,
            }],
          })
        }
      })
      step('廊顶与挑灯 · Cloister roof', '铺设青瓦坡顶与前檐暖灯。Fit the tiled cloister roof and hanging lanterns.', () => roof(0, w, 0, top, true))
      break
    }
  }

  const title = `${entry.name} · ${entry.nameEn}`
  return {
    id, title, source: 'template-local', prompt: `${title} / ${scale} / ${palette}`, bricks: b.bricks, steps,
    structures: [{
      id: `${id}-structure`, name: title, description: `${entry.description} ${entry.descriptionEn}`,
      brickIds: b.bricks.map(brick => brick.id), roofBrickIds: b.getRoofBrickIds(),
    }],
  }
}
