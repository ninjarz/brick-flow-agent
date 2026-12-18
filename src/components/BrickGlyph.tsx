import { yieldToBrowser } from '../lib/yieldToBrowser'
import { useEffect, useState } from 'react'
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { BrickColor, BrickFootprint, BrickKind, VoxelBlockVisual } from '../types/bricks'
import { brickById, colorHex, colorOpacity } from '../data/basicBricks'
import { createRound2x2AxleBodyGeometry, createRound2x2AxleGrilleBodyGeometry } from '../lib/csgBrickGeometry'
import { createLoadedLDrawPartGeometry, loadLDrawPartGeometry } from '../lib/ldrawVisualGeometry'
import {
  createCheeseSlopeGeometry,
  createCurvedSlope1x2Geometry,
  createCurvedSlope1x2OutlineGeometry,
  createCurvedSlope3x1Geometry,
  createCurvedSlope3x1OutlineGeometry,
  createInvertedSlope45Geometry,
  createSlope45Geometry,
} from '../lib/slopeGeometries'
import { createVoxelPreviewMaterials } from '../lib/voxelBlockMaterials'

type BrickGlyphProps = {
  brickId?: string
  kind: BrickKind
  footprint: BrickFootprint
  color?: BrickColor
  className?: string
  variant?: 'catalog' | 'compact'
}

const studRadius = 0.16
const studHeight = 0.12
const previewColor = '#cbd5e1'
const edgeColor = '#475569'
const cameraPosition = new Vector3(4.8, 3.7, 5.4)
const cameraTarget = new Vector3(0, 0, 0)
const viewWidthPx = 64
const viewHeightPx = 44
const viewPaddingPx = 8
const modelRotationY = -Math.PI / 5
const imageCache = new Map<string, string>()

let sharedRenderer: WebGLRenderer | undefined

const getCacheKey = (
  kind: BrickKind,
  footprint: BrickFootprint,
  brickId?: string,
  bodyColor = previewColor,
  ldrawLoaded = false,
  opacity = 1,
) =>
  `${brickId ?? kind}:${kind}:${footprint.widthStuds}x${footprint.depthStuds}x${footprint.heightStuds}:${bodyColor}:${opacity}:${ldrawLoaded ? 'ldraw' : 'fallback'}`

const getRenderer = () => {
  if (!sharedRenderer) {
    sharedRenderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    sharedRenderer.setClearColor(0x000000, 0)
    sharedRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    sharedRenderer.setSize(viewWidthPx, viewHeightPx, false)
  }
  return sharedRenderer
}

const getWorldCorners = (width: number, height: number, depth: number) =>
  [-width / 2, width / 2].flatMap((x) =>
    [-height / 2, height / 2].flatMap((y) =>
      [-depth / 2, depth / 2].map((z) => new Vector3(x, y, z)),
    ),
  )

const getProjectedSize = (width: number, height: number, depth: number) => {
  const forward = cameraTarget.clone().sub(cameraPosition).normalize()
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize()
  const up = new Vector3().crossVectors(right, forward).normalize()
  const modelRotation = new Matrix4().makeRotationY(modelRotationY)
  const projected = getWorldCorners(width, height, depth).map((corner) => {
    const rotated = corner.applyMatrix4(modelRotation)
    return {
      x: rotated.dot(right),
      y: rotated.dot(up),
    }
  })

  return {
    width: Math.max(...projected.map((point) => point.x)) - Math.min(...projected.map((point) => point.x)),
    height: Math.max(...projected.map((point) => point.y)) - Math.min(...projected.map((point) => point.y)),
  }
}

const getCameraZoom = (kind: BrickKind, footprint: BrickFootprint, brickId?: string) => {
  const width = kind === 'wheel' ? 1.2 : footprint.widthStuds + studRadius * 2
  const depth =
    brickId === 'plate-bar-end-1x2' || brickId === 'plate-clip-open-1x1'
      ? footprint.depthStuds + 0.8
      : kind === 'wheel'
        ? 1.2
        : footprint.depthStuds + studRadius * 2
  const height =
    kind === 'wheel'
      ? 1.2
      : footprint.heightStuds + (kind === 'tile' || kind === 'block' ? 0 : studHeight) + (kind === 'slope' ? 0.1 : 0)
  const projected = getProjectedSize(width, height, depth)
  const usableWidth = viewWidthPx - viewPaddingPx * 2
  const usableHeight = viewHeightPx - viewPaddingPx * 2

  return Math.min(usableWidth / projected.width, usableHeight / projected.height, 34)
}

const addEdges = (mesh: Mesh, threshold = 12) => {
  const edges = new LineSegments(
    new EdgesGeometry(mesh.geometry, threshold),
    new LineBasicMaterial({ color: edgeColor }),
  )
  mesh.add(edges)
}

const makeMesh = (
  geometry: BoxGeometry | CylinderGeometry | BufferGeometry | TorusGeometry,
  color = previewColor,
  threshold = 12,
  flatShading = false,
  showEdges = true,
) => {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.54, flatShading }))
  if (showEdges) addEdges(mesh, threshold)
  return mesh
}

const addRound2x2AxleBody = (group: Group, color: string, height: number, grille = false) => {
  const body = new Mesh(grille ? createRound2x2AxleGrilleBodyGeometry(height) : createRound2x2AxleBodyGeometry(height), new MeshStandardMaterial({ color, roughness: 0.54 }))
  group.add(body)
  for (const x of [-0.5, 0.5]) {
    for (const z of [-0.5, 0.5]) {
      const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), color, 18)
      stud.position.set(x, height / 2 + studHeight / 2, z)
      group.add(stud)
    }
  }
}

const addGroovedCone1x1Body = (group: Group, color: string, height: number) => {
  const body = makeMesh(new CylinderGeometry(0.28, 0.5, height, 40), color, 14)
  const groove = makeMesh(new TorusGeometry(0.25, 0.028, 10, 32), '#111827', 12)
  const topHole = makeMesh(new CylinderGeometry(0.16, 0.16, 0.018, 24), '#111827', 12)
  groove.rotation.x = Math.PI / 2
  groove.position.y = height / 2 - 0.12
  topHole.position.y = height / 2 + 0.006
  group.add(body, groove, topHole)
}

const addRoundEyeTileBody = (group: Group, brickId: string, height: number) => {
  const body = makeMesh(new CylinderGeometry(0.5, 0.5, height, 40), '#f8fafc', 18)
  body.position.set(0.5, height / 2, 0.5)
  group.add(body)

  if (brickId === 'tile-eye-closed-1x1') {
    const closedLine = makeMesh(new BoxGeometry(0.48, 0.018, 0.07), '#111827', 12)
    closedLine.position.set(0.5, height + 0.012, 0.52)
    group.add(closedLine)
    return
  }

  const pupilOffset = brickId === 'tile-eye-offset-1x1' || brickId === 'tile-eye-1x1' ? 0.08 : 0
  const iris = makeMesh(new CylinderGeometry(0.24, 0.24, 0.018, 28), '#1e40af', 18)
  const pupil = makeMesh(new CylinderGeometry(0.11, 0.11, 0.02, 24), '#111827', 18)
  iris.position.set(0.5 + pupilOffset, height + 0.012, 0.5)
  pupil.position.set(0.535 + pupilOffset, height + 0.026, 0.535)
  group.add(iris, pupil)
}

const addGrilleTile1x2Body = (group: Group, height: number, bodyColor: string) => {
  const body = makeMesh(new BoxGeometry(2, height, 1), bodyColor, 12)
  body.position.set(1, height / 2, 0.5)
  group.add(body)
  for (const x of [0.7, 1, 1.3]) {
    const grille = makeMesh(new BoxGeometry(0.08, 0.018, 0.74), '#64748b', 12)
    grille.position.set(x, height + 0.012, 0.5)
    group.add(grille)
  }
}

const makeSlopeGeometry = (width: number, height: number, depth: number) => {
  const geometry = new BufferGeometry()
  const x0 = width / -2
  const x1 = width / 2
  const y0 = height / -2
  const lowY = y0 + height / 3
  const y1 = height / 2
  const z0 = depth / -2
  const z1 = depth / 2
  const highFlatDepth = depth > 1 ? 1 : depth * 0.22
  const slopeZ1 = z1 - highFlatDepth
  const vertices = new Float32Array([
    x0, y0, z0, x1, y0, z1, x1, y0, z0,
    x0, y0, z0, x0, y0, z1, x1, y0, z1,
    x0, y0, z0, x1, y0, z0, x1, lowY, z0,
    x0, y0, z0, x1, lowY, z0, x0, lowY, z0,
    x0, y0, z1, x1, y1, z1, x1, y0, z1,
    x0, y0, z1, x0, y1, z1, x1, y1, z1,
    x0, y0, z0, x0, y0, z1, x0, y1, z1,
    x0, y0, z0, x0, y1, z1, x0, y1, slopeZ1,
    x0, y0, z0, x0, y1, slopeZ1, x0, lowY, z0,
    x1, y0, z0, x1, y1, z1, x1, y0, z1,
    x1, y0, z0, x1, y1, slopeZ1, x1, y1, z1,
    x1, y0, z0, x1, lowY, z0, x1, y1, slopeZ1,
    x0, lowY, z0, x1, lowY, z0, x1, y1, slopeZ1,
    x0, lowY, z0, x1, y1, slopeZ1, x0, y1, slopeZ1,
    x0, y1, slopeZ1, x1, y1, slopeZ1, x1, y1, z1,
    x0, y1, slopeZ1, x1, y1, z1, x0, y1, z1,
  ])

  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  return geometry
}

const localBrickPosition = (
  xStud: number,
  yStud: number,
  zStud: number,
  widthStuds: number,
  heightStuds: number,
  depthStuds: number,
) => new Vector3(
  xStud - widthStuds / 2,
  yStud - heightStuds / 2,
  zStud - depthStuds / 2,
)

const makeVoxelPreviewMesh = (
  visual: VoxelBlockVisual,
  size: [number, number, number],
  position: [number, number, number] = [0, 0, 0],
  rotationY = 0,
  showEdges = true,
) => {
  const mesh = new Mesh(new BoxGeometry(...size), createVoxelPreviewMaterials(visual))
  mesh.position.set(...position)
  mesh.rotation.y = rotationY
  if (showEdges) addEdges(mesh)
  return mesh
}

const addVoxelPreviewBody = (
  group: Group,
  visual: VoxelBlockVisual,
  width: number,
  height: number,
  depth: number,
) => {
  if (visual.shape === 'stairs') {
    group.add(
      makeVoxelPreviewMesh(visual, [width, height / 2, depth], [0, -height / 4, 0]),
      makeVoxelPreviewMesh(visual, [width, height / 2, depth / 2], [0, height / 4, depth / 4]),
    )
    return
  }

  if (visual.shape === 'fence') {
    const postWidth = Math.min(width, depth) * 0.3
    const railHeight = height * 0.16
    const railDepth = Math.min(width, depth) * 0.16
    group.add(makeVoxelPreviewMesh(visual, [postWidth, height, postWidth]))
    for (const y of [-height * 0.2, height * 0.22]) {
      group.add(
        makeVoxelPreviewMesh(visual, [width, railHeight, railDepth], [0, y, 0]),
        makeVoxelPreviewMesh(visual, [railDepth, railHeight, depth], [0, y, 0]),
      )
    }
    return
  }

  if (visual.shape === 'cross') {
    const planeWidth = Math.min(width, depth) * 1.08
    group.add(
      makeVoxelPreviewMesh(visual, [planeWidth, height, 0.035], [0, 0, 0], Math.PI / 4, false),
      makeVoxelPreviewMesh(visual, [planeWidth, height, 0.035], [0, 0, 0], -Math.PI / 4, false),
    )
    return
  }

  group.add(makeVoxelPreviewMesh(visual, [width, height, depth]))
}

const buildPreviewGroup = (kind: BrickKind, footprint: BrickFootprint, brickId?: string, bodyColor = previewColor) => {
  const width = footprint.widthStuds
  const depth = footprint.depthStuds
  const height = footprint.heightStuds
  const group = new Group()
  group.rotation.y = modelRotationY

  const definition = brickId ? brickById.get(brickId) : undefined
  if (definition?.voxelVisual) {
    addVoxelPreviewBody(group, definition.voxelVisual, width, height, depth)
    return group
  }

  if (kind === 'wheel') {
    const wheel = makeMesh(new CylinderGeometry(0.48, 0.48, 0.34, 36), bodyColor, 18)
    const hub = makeMesh(new CylinderGeometry(0.22, 0.22, 0.04, 28), '#eef2f7', 18)
    const wheelGroup = new Group()
    wheelGroup.rotation.z = Math.PI / 2
    hub.position.z = 0.18
    wheelGroup.add(wheel, hub)
    group.add(wheelGroup)
    return group
  }

  if (kind === 'axle') {
    const axle = makeMesh(new CylinderGeometry(0.09, 0.09, Math.max(width + 2, 3), 18), bodyColor, 12)
    axle.rotation.z = Math.PI / 2
    group.add(axle)
    return group
  }

  if (kind === 'propeller') {
    const bladeLength = Math.max(1.6, width * 0.36)
    const bladeWidth = Math.max(0.38, width * 0.11)
    const bladeThickness = Math.max(0.08, height * 0.34)
    const bladeOffset = width * 0.25

    for (let index = 0; index < 4; index += 1) {
      const angle = (index * Math.PI) / 2
      const blade = makeMesh(new BoxGeometry(bladeLength, bladeThickness, bladeWidth), bodyColor, 12)
      blade.position.set(Math.cos(angle) * bladeOffset, 0, Math.sin(angle) * bladeOffset)
      blade.rotation.y = -angle
      group.add(blade)
    }

    const hub = makeMesh(new CylinderGeometry(0.46, 0.46, height, 36), bodyColor, 18)
    const hole = makeMesh(new TorusGeometry(0.24, 0.055, 12, 32), '#64748b', 16)
    hole.rotation.x = Math.PI / 2
    hole.position.y = height / 2 + 0.012
    group.add(hub, hole)
    return group
  }

  if (brickId === 'plate-bar-end-1x2' || brickId === 'plate-clip-open-1x1') {
    const brickGroup = new Group()
    const body = makeMesh(new BoxGeometry(width, height, depth), bodyColor, 12)
    brickGroup.add(body)

    if (brickId === 'plate-bar-end-1x2') {
      const handle = makeMesh(new CylinderGeometry(0.1, 0.1, 0.72, 18), bodyColor, 14)
      handle.position.copy(localBrickPosition(1.5, height / 2, -0.35, width, height, depth))
      handle.rotation.z = Math.PI / 2
      const neck = makeMesh(new BoxGeometry(0.35, 0.16, 0.34), bodyColor, 12)
      neck.position.copy(localBrickPosition(1.22, height / 2, -0.18, width, height, depth))
      brickGroup.add(handle, neck)
    } else {
      for (const xOffset of [-0.18, 0.18]) {
        const jaw = makeMesh(new BoxGeometry(0.18, 0.18, 0.52), bodyColor, 12)
        jaw.position.copy(localBrickPosition(0.5 + xOffset, height / 2, 1.05, width, height, depth))
        brickGroup.add(jaw)
      }
      const bridge = makeMesh(new CylinderGeometry(0.12, 0.12, 0.52, 18), bodyColor, 14)
      bridge.position.copy(localBrickPosition(0.5, height / 2, 1.22, width, height, depth))
      bridge.rotation.z = Math.PI / 2
      brickGroup.add(bridge)
    }

    for (let studX = 0; studX < width; studX += 1) {
      for (let studZ = 0; studZ < depth; studZ += 1) {
        const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), bodyColor, 18)
        stud.position.copy(localBrickPosition(studX + 0.5, height + studHeight / 2, studZ + 0.5, width, height, depth))
        brickGroup.add(stud)
      }
    }

    group.add(brickGroup)
    return group
  }

  if (brickId === 'brick-round-2x2-axle' || brickId === 'plate-round-2x2-axle' || brickId === 'brick-round-2x2-axle-grille' || brickId === 'cone-1x1-groove') {
    const brickGroup = new Group()
    if (brickId === 'brick-round-2x2-axle' || brickId === 'plate-round-2x2-axle' || brickId === 'brick-round-2x2-axle-grille') {
      addRound2x2AxleBody(brickGroup, bodyColor, height, brickId === 'brick-round-2x2-axle-grille')
    } else {
      addGroovedCone1x1Body(brickGroup, bodyColor, height)
    }

    group.add(brickGroup)
    return group
  }

  if (brickId === 'plate-jumper-2x2' || brickId === 'plate-jumper-1x2') {
    const brickGroup = new Group()
    brickGroup.position.set(-width / 2, -height / 2, -depth / 2)
    const body = makeMesh(new BoxGeometry(width, height, depth), bodyColor, 12)
    body.position.set(width / 2, height / 2, depth / 2)
    const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), bodyColor, 18)
    stud.position.set(width / 2, height + studHeight / 2, depth / 2)
    brickGroup.add(body, stud)
    group.add(brickGroup)
    return group
  }

  if (brickId === 'tile-eye-1x1' || brickId === 'tile-eye-closed-1x1' || brickId === 'tile-eye-offset-1x1' || brickId === 'tile-eye-centered-1x1') {
    const brickGroup = new Group()
    brickGroup.position.set(-width / 2, -height / 2, -depth / 2)
    addRoundEyeTileBody(brickGroup, brickId, height)
    group.add(brickGroup)
    return group
  }

  if (brickId === 'tile-grille-1x2') {
    const brickGroup = new Group()
    brickGroup.position.set(-width / 2, -height / 2, -depth / 2)
    addGrilleTile1x2Body(brickGroup, height, bodyColor)
    group.add(brickGroup)
    return group
  }

  if (brickId === 'slope-1x2' || brickId === 'slope-cheese-1x1' || brickId === 'curved-slope-1x2' || brickId === 'slope-curved-3x1' || brickId === 'inverted-slope-1x2') {
    const brickGroup = new Group()
    brickGroup.position.set(-width / 2, -height / 2, -depth / 2)
    let geometry: BufferGeometry

    if (brickId === 'slope-cheese-1x1') {
      geometry = createCheeseSlopeGeometry(width, height, depth)
    } else if (brickId === 'curved-slope-1x2') {
      geometry = createCurvedSlope1x2Geometry(width, height, depth)
    } else if (brickId === 'slope-curved-3x1') {
      geometry = createCurvedSlope3x1Geometry(width, height, depth)
    } else if (brickId === 'inverted-slope-1x2') {
      geometry = createInvertedSlope45Geometry(width, height, depth)
    } else {
      geometry = createSlope45Geometry(width, height, depth)
    }

    const showEdges = brickId !== 'curved-slope-1x2' && brickId !== 'slope-curved-3x1'
    const body = makeMesh(geometry, bodyColor, 12, showEdges, showEdges)
    body.position.set(width / 2, height / 2, depth / 2)
    brickGroup.add(body)

    if (brickId === 'slope-1x2') {
      const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), bodyColor, 18)
      stud.position.set(width - 0.5, height + studHeight / 2, depth / 2)
      brickGroup.add(stud)
    } else if (brickId === 'curved-slope-1x2') {
      const platformTopY = height - Math.min(0.4, height / 4)
      const outline = new LineSegments(
        createCurvedSlope1x2OutlineGeometry(width, height, depth),
        new LineBasicMaterial({ color: edgeColor }),
      )
      outline.position.set(width / 2, height / 2, depth / 2)
      const recess = new Mesh(
        new TorusGeometry(studRadius * 1.42, 0.011, 8, 40),
        new MeshStandardMaterial({ color: edgeColor, roughness: 0.5 }),
      )
      recess.rotation.x = Math.PI / 2
      recess.position.set(width - 0.5, platformTopY + 0.01, depth / 2)
      const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight * 0.6, 24), bodyColor, 18)
      stud.position.set(width - 0.5, platformTopY + studHeight * 0.3, depth / 2)
      brickGroup.add(outline)
      brickGroup.add(recess)
      brickGroup.add(stud)
    } else if (brickId === 'slope-curved-3x1') {
      const outline = new LineSegments(
        createCurvedSlope3x1OutlineGeometry(width, height, depth),
        new LineBasicMaterial({ color: edgeColor }),
      )
      outline.position.set(width / 2, height / 2, depth / 2)
      brickGroup.add(outline)
    }

    group.add(brickGroup)
    return group
  }

  const brickGroup = new Group()
  brickGroup.position.set(-width / 2, -height / 2, -depth / 2)
  const body = makeMesh(
    kind === 'round'
      ? new CylinderGeometry(Math.min(width, depth) / 2, Math.min(width, depth) / 2, height, 32)
      : kind === 'cone'
        ? new CylinderGeometry(Math.max(0.28, Math.min(width, depth) * 0.17), Math.min(width, depth) / 2, height, 36)
      : kind === 'slope'
        ? makeSlopeGeometry(width, height, depth)
        : new BoxGeometry(width, height, depth),
    bodyColor,
    kind === 'round' ? 20 : 12,
    kind === 'slope',
  )
  body.position.set(width / 2, height / 2, depth / 2)
  brickGroup.add(body)

  if (kind === 'cone') {
    const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), bodyColor, 18)
    stud.position.set(width / 2, height + studHeight / 2, depth / 2)
    brickGroup.add(stud)
  } else if (kind !== 'tile' && kind !== 'block') {
    for (let studX = 0; studX < width; studX += 1) {
      for (let studZ = 0; studZ < depth; studZ += 1) {
        if (kind === 'slope' && studZ !== depth - 1) continue
        const stud = makeMesh(new CylinderGeometry(studRadius, studRadius, studHeight, 24), bodyColor, 18)
        stud.position.set(studX + 0.5, height + studHeight / 2, studZ + 0.5)
        brickGroup.add(stud)
      }
    }
  }

  group.add(brickGroup)
  return group
}

const disposeScene = (scene: Scene) => {
  scene.traverse((object) => {
    if (object instanceof Mesh || object instanceof LineSegments) {
      object.geometry.dispose()
      if (Array.isArray(object.material)) {
        object.material.forEach((material) => material.dispose())
      } else {
        object.material.dispose()
      }
    }
  })
}

const catalogPreviewFrame = { width: 82, height: 58, padding: 4, pixelRatio: 2 }
const catalogEye = new Vector3(3.5, 5.5, 8.8)
const maxPixelsPerStud = 23
const frameCatalogBrick = (model: Group, footprint: BrickFootprint) => {
    // A long run of studs reads best along the screen rather than into depth.
    model.rotation.y = footprint.depthStuds > footprint.widthStuds * 1.2 ? Math.PI / 2 : 0
    model.updateMatrixWorld(true)
    const { width, height, padding } = catalogPreviewFrame
    const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 100)
    camera.position.copy(catalogEye)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)
    // Frame the real solid bounds in camera space, not nominal dimensions or edges.
    // This includes studs, handles and clips, and also works with fallback meshes.
    const transform = new Matrix4()
    const point = new Vector3()
    const min = new Vector3(Infinity, Infinity, Infinity)
    const max = new Vector3(-Infinity, -Infinity, -Infinity)
    model.traverse((object) => {
        if (!(object instanceof Mesh))
            return
        const geometry = object.geometry
        if (!geometry.boundingBox)
            geometry.computeBoundingBox()
        const bounds = geometry.boundingBox
        if (!bounds || bounds.isEmpty())
            return
        transform.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)
        for (const x of [bounds.min.x, bounds.max.x]) {
            for (const y of [bounds.min.y, bounds.max.y]) {
                for (const z of [bounds.min.z, bounds.max.z]) {
                    point.set(x, y, z).applyMatrix4(transform)
                    min.min(point)
                    max.max(point)
                }
            }
        }
    })
    if (!Number.isFinite(min.x) || !Number.isFinite(max.x))
        return camera
    camera.zoom = Math.min((width - padding * 2) / Math.max(max.x - min.x, 0.001), (height - padding * 2) / Math.max(max.y - min.y, 0.001), maxPixelsPerStud)
    const back = Math.max(0, max.z + 2)
    camera.position.add(point.set((min.x + max.x) / 2, (min.y + max.y) / 2, back).applyQuaternion(camera.quaternion))
    camera.far = Math.max(camera.far, back - min.z + 2)
    camera.updateMatrixWorld(true)
    camera.updateProjectionMatrix()
    return camera
}
const lightCatalogBrick = (scene: Scene) => {
    const key = new DirectionalLight(0xfff9ee, 2.25)
    key.position.set(-3.8, 6.1, 4.5)
    const fill = new DirectionalLight(0xe5efff, 0.55)
    fill.position.set(6, 2.8, -1.5)
    scene.add(new AmbientLight(0xf2f6ff, 0.85), key, fill)
}

const renderGlyph = (
  kind: BrickKind,
  footprint: BrickFootprint,
  brickId?: string,
  bodyColor = previewColor,
  ldrawLoaded = false,
  opacity = 1,
  variant: BrickGlyphProps['variant'] = 'catalog',
) => {
  const cacheKey = variant + ':' + getCacheKey(kind, footprint, brickId, bodyColor, ldrawLoaded, opacity)
  const cached = imageCache.get(cacheKey)
  if (cached) return cached

  const scene = new Scene()
  const ldrawDefinition = brickId ? brickById.get(brickId) : undefined
  const ldrawGeometry = ldrawLoaded && ldrawDefinition
    ? createLoadedLDrawPartGeometry(ldrawDefinition.partNumber, ldrawDefinition.footprint)?.clone()
    : undefined
  const model = ldrawGeometry ? new Group() : buildPreviewGroup(kind, footprint, brickId, bodyColor)
  if (ldrawGeometry) {
    model.rotation.y = modelRotationY
    model.add(makeMesh(ldrawGeometry, bodyColor, 12, false, true))
  }
  scene.add(model)
  const catalog = variant === 'catalog'
  let camera: OrthographicCamera
  if (catalog) {
    camera = frameCatalogBrick(model, footprint)
    lightCatalogBrick(scene)
  } else {
    camera = new OrthographicCamera(-viewWidthPx / 2, viewWidthPx / 2, viewHeightPx / 2, -viewHeightPx / 2, 0.1, 100)
    camera.position.copy(cameraPosition)
    camera.lookAt(cameraTarget)
    camera.zoom = getCameraZoom(kind, footprint, brickId)
    camera.updateProjectionMatrix()
    scene.add(new AmbientLight(0xffffff, 1.35))
    const light = new DirectionalLight(0xffffff, 2.2)
    light.position.set(3.5, 5, 4)
    scene.add(light)
  }

  if (opacity < 1 && ldrawDefinition?.pack !== 'minecraft') {
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        material.transparent = true
        material.opacity *= opacity
        material.depthWrite = false
      }
    })
  }

  const renderer = getRenderer()
  const { width, height, pixelRatio } = catalog
    ? catalogPreviewFrame
    : { width: viewWidthPx, height: viewHeightPx, pixelRatio: Math.min(window.devicePixelRatio || 1, 2) }
  if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio)
  if (renderer.domElement.width !== Math.floor(width * pixelRatio) || renderer.domElement.height !== Math.floor(height * pixelRatio)) {
    renderer.setSize(width, height, false)
  }
  renderer.clear()
  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL('image/png')
  imageCache.set(cacheKey, url)
  disposeScene(scene)
  return url
}

// Never generate a whole catalogue inside one React effect flush.
const glyphJobs: Array<() => void> = []
let renderingGlyphs = false
const enqueueGlyph = (render: () => void) => {
  glyphJobs.push(render)
  if (renderingGlyphs) return
  renderingGlyphs = true
  void (async () => {
    try {
      while (glyphJobs.length) { await yieldToBrowser(); glyphJobs.shift()!() }
    } finally { renderingGlyphs = false }
  })()
}

export const BrickGlyph = ({ brickId, kind, footprint, color, className, variant = 'catalog' }: BrickGlyphProps) => {
  const bodyColor = color ? colorHex[color] : previewColor
  const bodyOpacity = color ? colorOpacity[color] : 1
  const [image, setImage] = useState(() => {
    const url = imageCache.get(variant + ':' + getCacheKey(kind, footprint, brickId, bodyColor, true, bodyOpacity))
    if (url) return { url, source: 'ldraw' }
    const fallback = imageCache.get(variant + ':' + getCacheKey(kind, footprint, brickId, bodyColor, false, bodyOpacity))
    return fallback ? { url: fallback, source: 'fallback' } : undefined
  })

  useEffect(() => {
    let cancelled = false
    const render = (loaded: boolean) => enqueueGlyph(() => {
      if (!cancelled) setImage({ url: renderGlyph(kind, footprint, brickId, bodyColor, loaded, bodyOpacity, variant), source: loaded ? 'ldraw' : 'fallback' })
    })
    const ldrawDefinition = brickId ? brickById.get(brickId) : undefined
    if (ldrawDefinition) {
      // Use the final mould directly instead of building costly procedural
      // geometry that is discarded as soon as the official mould loads.
      loadLDrawPartGeometry(ldrawDefinition.partNumber, ldrawDefinition.footprint).then((geometry) => {
        if (!cancelled) render(Boolean(geometry))
      }).catch(() => { if (!cancelled) render(false) })
    } else render(false)

    return () => {
      cancelled = true
    }
  }, [bodyColor, bodyOpacity, brickId, footprint, kind, variant])

  return (
    <span className={className} aria-hidden="true">
      {image && <img src={image.url} alt="" data-glyph-source={variant === 'catalog' ? image.source : undefined} />}
    </span>
  )
}
