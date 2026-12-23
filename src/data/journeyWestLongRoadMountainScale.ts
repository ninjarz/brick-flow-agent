import { ArchitectureBuilder, ARCH_BRICK_H as H } from '../lib/brickArchitecture'
import type { BuildPlan } from '../types/bricks'

/** This pass is mounted by the expanded catalogue only. Infer each local
 * origin from the existing assembly so transplanted enclaves stay together. */
export function deepenLongRoadMountains(plan: BuildPlan) {
  for (const id of ['struct-banana-cave','struct-baihu-ridge','struct-huaguo-mountain','struct-flaming-mountain-north','struct-flaming-mountain-south']) {
    const group = plan.structures!.find(g => g.id === id)!
    const ids = new Set(group.brickIds)
    const pieces = plan.bricks.filter(p => ids.has(p.id))
    const b = new ArchitectureBuilder('xy-long-road-' + id)
    if (id === 'struct-banana-cave') {
      const caps = new Set(group.roofBrickIds)
      for (const part of pieces) if (caps.has(part.id)) part.pose.yStud = Math.round((part.pose.yStud + 4.8) * 10) / 10
      // Continue the existing stone colonnade, not the mechanism. A band
      // of natural rock windows in the side walls picks out the crown.
      for (let i = 0; i < 4; i++) {
        const y = 10.8 + i * H
        for (const z of [19,47]) {
          for (const x of [0,8,16]) b.place('brick-2x8', 'gray', x, y, z)
          b.place('brick-2x4','gray',24,y,z)
        }
        for (const x of [0,26]) {
          for (const z of [21,29,37]) {
            if (i > 0 && i < 3) b.place('brick-2x4','gray',x,y,z,1)
            else b.place('brick-2x8','gray',x,y,z,1)
          }
          b.place('brick-2x2','gray',x,y,45)
        }
        for (const x of [5,21]) for (const z of [24,32,42]) b.place('brick-2x2', i === 3 ? 'black' : 'gray',x,y,z)
      }
    } else if (id === 'struct-baihu-ridge') {
      // Preserve the low kitchen roof; daylight enters the taller front hall
      // through paired clerestory windows rather than a solid stone tower.
      const caps = new Set(group.roofBrickIds)
      for (const p of pieces) if (caps.has(p.id) &&
        (p.pose.yStud >= 8.4 - .001 || p.pose.zStud === -3)) p.pose.yStud += 4.8
      for (let n = 0; n < 4; n++) {
        const y = 8.4 + n * H
        for (const x of [31,37]) for (const z of [-11,-5]) b.place('brick-1x1','brown',x,y,z)
        for (const x of [32,35]) b.place('brick-1x2',n === 3 ? 'brown' : 'trans-yellow',x,y,-11)
        b.place('brick-1x1','brown',34,y,-11)
        if (n === 3) for (const x of [31,37]) b.place('brick-1x4','brown',x,y,-10,1)
      }
    } else if (id === 'struct-huaguo-mountain') {
      const roof = pieces.filter(p => p.id.startsWith('xy-huaguo-cave-roof-'))
      const origin = roof[0]
      if (!origin) throw new Error('Huaguo split spring is missing')
      const dx = origin.pose.xStud, dz = origin.pose.zStud + 38
      // Both original peaks rise over a taller chamber; the left branch of
      // the spring continues on a fractured upper spine.
      for (const p of roof) p.pose.yStud += 4.8
      for (let i=0;i<4;i++) {
        const y = 7.2 + i * H
        b.place('brick-1x6','gray',dx+2,y,dz-38)
        b.place('brick-1x6','gray',dx+8,y,dz-38)
        b.place('brick-1x6','gray',dx+14,y,dz-38)
        for (const x of [0,20]) b.place('brick-2x4','gray',dx+x,y,dz-38,1)
        b.place('brick-1x2','gray',dx+10,y,dz-35)
        b.place('brick-1x4','gray',dx+16,y,dz-35)
        b.place('brick-1x2','trans-cyan',dx+4,13.2+i*H,dz-34)
      }
      for (const p of roof) {
        if (p.pose.xStud >= dx && p.pose.xStud < dx+8 && p.pose.zStud === dz-38 && p.pose.yStud >= 20.4-.001) p.pose.yStud += 12
      }
      for (let i=0;i<10;i++) b.place('brick-2x8', i < 3 ? 'lego-72' : 'gray', dx,20.4+i*H,dz-38)
    } else {
      const north = id.endsWith('north')
      const crestX = north ? -10 : -8, crestZ = north ? -38 : 36, oldY = 15.6
      const cap = pieces.filter(p => p.pose.xStud === crestX && [crestZ,crestZ+2].includes(p.pose.zStud) &&
        Math.abs(p.pose.yStud-oldY)<.001 && p.brickId.startsWith('slope-'))
      if (cap.length !== 2) throw new Error('Missing volcanic ridge crowns for ' + id)
      const courses = north ? 13 : 14
      for (const p of cap) p.pose.yStud += courses*H
      for (let i=0;i<courses;i++) b.place('brick-2x4', i===3 || i===4 ? 'gray':'black',crestX, oldY+i*H,crestZ,1)
    }
    const added = b.bricks.map(p => p.id)
    const step = plan.steps.find(s => s.brickIds.includes(group.brickIds[0]))
    plan.bricks.push(...b.bricks)
    group.brickIds.push(...added)
    if (step && step.brickIds !== group.brickIds) step.brickIds.push(...added)
    if (id === 'struct-huaguo-mountain') group.roofBrickIds!.push(...b.bricks.filter(p=>p.pose.yStud>=20.4-.001).map(p=>p.id))
  }
}
