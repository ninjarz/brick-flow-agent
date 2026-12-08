import { CanvasTexture, SRGBColorSpace } from 'three'

export type MinifigureExpression =
  | 'idle'
  | 'happy'
  | 'wink'
  | 'blink'
  | 'curious'
  | 'chat'
  | 'attack'
  | 'hurt'
  | 'dead'

export const MINIFIGURE_EXPRESSIONS: readonly MinifigureExpression[] = [
  'idle',
  'happy',
  'wink',
  'blink',
  'curious',
  'chat',
  'attack',
  'hurt',
  'dead',
]

const cache = new Map<string, CanvasTexture>()

/** Printed artwork stays flat against the mould, like a decorated minifigure. */
export const getMinifigurePrint = (
  role: string,
  surface: 'torso' | 'face' | 'shield',
  accent: string,
  expression: MinifigureExpression = 'idle',
) => {
  if (typeof document === 'undefined') return
  const key = surface === 'face' ? `${role}:${surface}:${expression}` : `${role}:${surface}:${accent}`
  const cached = cache.get(key)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const line = (points: number[][], color: string, width: number) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
    ctx.stroke()
  }
  const dot = (x: number, y: number, radius: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const blush = (alpha = 0.36, radiusX = 34, radiusY = 20) => {
    ctx.fillStyle = `rgba(244, 114, 140, ${alpha})`
    for (const x of [126, 386]) {
      ctx.beginPath()
      ctx.ellipse(x, 286, radiusX, radiusY, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const sparklyEye = (x: number, y: number, r = 24) => {
    dot(x, y, r, '#272622')
    dot(x - r * 0.28, y - r * 0.3, r * 0.3, '#fffdf7')
    dot(x + r * 0.24, y + r * 0.26, r * 0.14, '#fffdf7')
  }
  const gold = '#d2b370'
  const ink = '#272622'
  if (surface === 'shield') {
    dot(256, 256, 248, '#b49657')
    dot(256, 256, 230, '#57212b')
    ctx.strokeStyle = gold; ctx.lineWidth = 5
    ctx.beginPath(); ctx.arc(256, 256, 212, 0, Math.PI * 2); ctx.stroke()
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8
      dot(256 + Math.sin(angle) * 238, 256 + Math.cos(angle) * 238, 5, '#f3df9a')
    }
    for (const sign of [-1, 1]) for (let i = 0; i < 5; i++) {
      line([[256 + sign * 15, 222 + i * 15], [256 + sign * (140 - i * 20), 153 + i * 35], [256 + sign * 55, 298]], gold, 13)
    }
    line([[256, 180], [283, 247], [256, 325], [229, 247], [256, 180]], gold, 12)
    dot(256, 244, 12, '#f3df9a')
  } else if (surface === 'face') {
    const brow = role === 'priest' ? '#8a8072' : '#553b2d'
    const browW = role === 'priest' ? 14 : 11

    // Subtle role traits (freckles, lashes, stubble, priest beard) stay consistent across expressions
    if (role === 'archer') {
      for (const x of [133, 152, 175, 337, 360, 379]) dot(x, 286 + x % 11, 4, '#bc8059')
    } else if (role === 'knight') {
      for (let x = 185; x <= 330; x += 22) line([[x, 378 + Math.abs(x - 256) * -.12], [x + 3, 386 + Math.abs(x - 256) * -.12]], '#9e7354', 3)
    } else if (role === 'priest') {
      line([[203, 368], [256, 396], [309, 368]], '#e8ddc5', 20)
    } else if (role === 'engineer') {
      // Workshop soot smudge on cheek & short engineer mustache
      ctx.fillStyle = 'rgba(56, 46, 38, 0.28)'
      ctx.beginPath()
      ctx.ellipse(362, 276, 30, 14, -0.25, 0, Math.PI * 2)
      ctx.fill()
      line([[212, 294], [256, 286], [300, 294]], '#6b4226', 11)
    }

    if (role === 'skeleton') {
      // Classic LEGO skull face with hollow sockets, triangular nose cavity, and grinning teeth
      ctx.fillStyle = '#e8e4d8'
      ctx.fillRect(0, 0, 512, 512)
      const skullInk = '#1a1d24'
      if (expression === 'dead') {
        for (const cx of [174, 338]) {
          line([[cx - 28, 202], [cx + 28, 258]], skullInk, 14)
          line([[cx + 28, 202], [cx - 28, 258]], skullInk, 14)
        }
      } else {
        dot(174, 230, 38, skullInk)
        dot(338, 230, 38, skullInk)
        if (expression === 'attack' || expression === 'hurt') {
          dot(174, 230, 11, accent)
          dot(338, 230, 11, accent)
          line([[130, 174], [214, 198]], skullInk, 16)
          line([[382, 174], [298, 198]], skullInk, 16)
        }
      }
      ctx.fillStyle = skullInk
      ctx.beginPath()
      ctx.moveTo(256, 266)
      ctx.lineTo(234, 304)
      ctx.lineTo(278, 304)
      ctx.closePath()
      ctx.fill()
      line([[168, 344], [344, 344]], skullInk, 14)
      line([[176, 376], [336, 376]], skullInk, 10)
      for (const tx of [192, 224, 256, 288, 320]) {
        line([[tx, 336], [tx, 382]], skullInk, 10)
      }
    } else if (expression === 'dead') {
      // Cute KO face: bold "x x" eyes + 90-deg rotated "p" tongue-out mouth + dizzy blush
      blush(0.42, 36, 20)
      for (const cx of [173, 339]) {
        const s = 26
        line([[cx - s, 228 - s], [cx + s, 228 + s]], ink, 14)
        line([[cx + s, 228 - s], [cx - s, 228 + s]], ink, 14)
      }
      // Droopy sad brows
      line([[142, 178], [198, 162]], brow, browW)
      line([[370, 178], [314, 162]], brow, browW)
      // Horizontal mouth line with a cute pink tongue hanging out on the right side (rotated "p")
      ctx.fillStyle = '#fb7185'
      ctx.strokeStyle = ink
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.moveTo(272, 314)
      ctx.lineTo(272, 354)
      ctx.arc(301, 354, 29, Math.PI, 0, true)
      ctx.lineTo(330, 314)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Cute center crease on the tongue
      line([[301, 326], [301, 360]], '#e11d48', 6)
      // Main horizontal mouth bar (top stroke of rotated "p")
      line([[188, 314], [340, 314]], ink, 12)
    } else if (expression === 'hurt') {
      // Cute squeezed-shut "> <" eyes + wavy "ouch!" mouth + flushed cheeks + sweat drop
      blush(0.48, 38, 22)
      line([[146, 204], [196, 232], [146, 258]], ink, 14)
      line([[366, 204], [316, 232], [366, 258]], ink, 14)
      line([[144, 174], [198, 186]], brow, browW)
      line([[368, 174], [314, 186]], brow, browW)
      // Cute wavy ouch mouth
      line([[206, 324], [228, 308], [256, 324], [284, 308], [306, 324]], ink, 11)
      // Tiny blue sweat drop on upper right forehead
      ctx.fillStyle = '#7dd3fc'
      ctx.beginPath()
      ctx.moveTo(392, 134)
      ctx.quadraticCurveTo(410, 164, 392, 176)
      ctx.quadraticCurveTo(374, 164, 392, 134)
      ctx.fill()
    } else if (expression === 'attack') {
      // Cute determined battle face: angled V-brows, sparkly focused eyes, energetic battle shout "D"
      blush(0.32, 32, 18)
      sparklyEye(173, 234, 24)
      sparklyEye(339, 234, 24)
      line([[138, 168], [202, 192]], brow, browW + 2)
      line([[374, 168], [310, 192]], brow, browW + 2)
      // Cute energetic open shout mouth
      ctx.fillStyle = '#7f1d1d'
      ctx.strokeStyle = ink
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.moveTo(212, 306)
      ctx.lineTo(300, 306)
      ctx.quadraticCurveTo(298, 356, 256, 356)
      ctx.quadraticCurveTo(214, 356, 212, 306)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // Little pink tongue inside shout
      ctx.fillStyle = '#fb7185'
      ctx.beginPath()
      ctx.ellipse(256, 344, 24, 10, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (expression === 'happy') {
      // Cute "^ ^" happy curved eyes + wide joyful smile + bright blush
      blush(0.45, 36, 20)
      ctx.strokeStyle = ink
      ctx.lineWidth = 14
      ctx.lineCap = 'round'
      for (const cx of [173, 339]) {
        ctx.beginPath()
        ctx.arc(cx, 244, 28, Math.PI * 1.15, Math.PI * 1.85)
        ctx.stroke()
      }
      line([[142, 174], [172, 162], [200, 172]], brow, browW)
      line([[312, 172], [340, 162], [370, 174]], brow, browW)
      // Joyful open smile
      ctx.fillStyle = '#be123c'
      ctx.strokeStyle = ink
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.moveTo(202, 304)
      ctx.lineTo(310, 304)
      ctx.quadraticCurveTo(306, 358, 256, 358)
      ctx.quadraticCurveTo(206, 358, 202, 304)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fda4af'
      ctx.beginPath()
      ctx.ellipse(256, 344, 28, 11, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (expression === 'wink') {
      // Playful wink: left sparkly eye + right "<" wink + cute ":3" cat smile + rosy cheeks
      blush(0.44, 36, 20)
      sparklyEye(173, 232, 24)
      line([[362, 212], [318, 232], [362, 250]], ink, 13)
      line([[140, 172], [172, 162], [200, 172]], brow, browW)
      line([[314, 176], [344, 166], [372, 176]], brow, browW)
      // Cute ":3" cat mouth
      ctx.strokeStyle = ink
      ctx.lineWidth = 10
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(234, 316, 22, 0.12 * Math.PI, 0.92 * Math.PI)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(278, 316, 22, 0.08 * Math.PI, 0.88 * Math.PI)
      ctx.stroke()
    } else if (expression === 'blink') {
      // Soft natural blink: relaxed downward arcs + gentle smile
      blush(0.32, 32, 18)
      ctx.strokeStyle = ink
      ctx.lineWidth = 12
      ctx.lineCap = 'round'
      for (const cx of [173, 339]) {
        ctx.beginPath()
        ctx.arc(cx, 222, 26, 0.15 * Math.PI, 0.85 * Math.PI)
        ctx.stroke()
      }
      line([[140, 178], [172, 170], [200, 178]], brow, browW)
      line([[312, 178], [340, 170], [372, 178]], brow, browW)
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.ellipse(256, 312, 48, 22, 0, 0.15, Math.PI - 0.15)
      ctx.stroke()
    } else if (expression === 'curious') {
      // Cute curious / surprised look: big sparkly eyes + tiny round "o" mouth
      blush(0.36, 32, 18)
      sparklyEye(173, 232, 27)
      sparklyEye(339, 232, 27)
      line([[142, 160], [173, 148], [202, 160]], brow, browW)
      line([[310, 160], [339, 148], [370, 160]], brow, browW)
      ctx.fillStyle = '#9f1239'
      ctx.strokeStyle = ink
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.ellipse(256, 322, 20, 24, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    } else if (expression === 'chat') {
      // Happy talking expression: bright eyes + open rounded talking mouth + rosy cheeks
      blush(0.42, 35, 20)
      sparklyEye(173, 230, 24)
      sparklyEye(339, 230, 24)
      line([[140, 168], [170, 158], [200, 168]], brow, browW)
      line([[312, 168], [342, 158], [372, 168]], brow, browW)
      ctx.fillStyle = '#be123c'
      ctx.strokeStyle = ink
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.ellipse(256, 324, 34, 26, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fda4af'
      ctx.beginPath()
      ctx.ellipse(256, 338, 20, 10, 0, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // Default cute idle smile: big sparkly eyes, rosy blush, warm smile
      blush(0.34, 32, 18)
      sparklyEye(173, 232, 24)
      sparklyEye(339, 232, 24)
      if (role === 'archer') {
        line([[152, 224], [136, 212]], ink, 7)
        line([[360, 224], [376, 212]], ink, 7)
      }
      line([[139, 175], [166, 166], [196, 177]], brow, browW)
      line([[313, 176], [340, role === 'knight' ? 160 : 166], [370, 169]], brow, browW)
      ctx.strokeStyle = ink
      ctx.lineWidth = 9
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.ellipse(256, 312, 52, 25, 0, .14, Math.PI - .14)
      ctx.stroke()
    }
  } else {
    ctx.fillStyle = role === 'skeleton' ? '#e8e4d8' : role === 'engineer' ? '#b89566' : role === 'mage' ? '#413361' : role === 'knight' ? '#6b2330' : role === 'pikeman' ? '#3b4856' : role === 'archer' ? '#345745' : '#e7ddc1'
    ctx.fillRect(0, 0, 512, 512)
    if (role === 'skeleton') {
      // Classic LEGO skeleton ribcage & spine print with faction sash
      const boneDark = '#232730'
      ctx.fillStyle = boneDark
      ctx.fillRect(88, 92, 336, 320)
      // Spine column
      ctx.fillStyle = '#e8e4d8'
      ctx.fillRect(236, 62, 40, 384)
      // Curved ribs
      for (const ry of [128, 194, 260, 326]) {
        line([[110, ry], [234, ry + 12]], '#e8e4d8', 28)
        line([[402, ry], [278, ry + 12]], '#e8e4d8', 28)
      }
      // Subtle faction shoulder baldric
      line([[96, 18], [416, 444]], accent, 24)
      line([[96, 18], [416, 444]], gold, 5)
    } else {
    // Collar follows the mould's sloping shoulders.
    line([[148, 0], [256, 94], [364, 0]], '#282c30', 30)
    line([[148, 0], [256, 81], [364, 0]], gold, 8)
    if (role === 'knight') {
      for (let row = 0; row < 4; row++) {
        const y = 328 + row * 24
        line([[35, y], [256, y + 21], [477, y]], '#392c32', 12)
        line([[40, y - 5], [256, y + 14], [472, y - 5]], '#af8d75', 3)
      }
      line([[69, 26], [90, 308], [145, 366]], gold, 10)
      line([[443, 26], [422, 308], [367, 366]], gold, 10)
      // Winged crest with a diamond heart.
      for (const sign of [-1, 1]) {
        for (let feather = 0; feather < 4; feather++) line([[256 + sign * 12, 197 + feather * 12], [256 + sign * (100 - feather * 15), 149 + feather * 31], [256 + sign * 44, 236]], gold, 9)
      }
      ctx.fillStyle = gold
      ctx.beginPath(); ctx.moveTo(256, 158); ctx.lineTo(280, 213); ctx.lineTo(256, 260); ctx.lineTo(232, 213); ctx.closePath(); ctx.fill()
    } else if (role === 'pikeman') {
      // Riveted steel brigandine chestplate & faction shoulder straps
      line([[84, 24], [108, 430]], '#64748b', 22)
      line([[428, 24], [404, 430]], '#64748b', 22)
      for (let row = 0; row < 5; row++) {
        const y = 148 + row * 54
        line([[112, y], [400, y]], '#28323e', 10)
        for (let col = 0; col < 5; col++) {
          dot(148 + col * 54, y - 16, 7, '#cbd5e1')
        }
      }
      ctx.fillStyle = accent
      ctx.beginPath(); ctx.moveTo(256, 130); ctx.lineTo(298, 206); ctx.lineTo(256, 282); ctx.lineTo(214, 206); ctx.closePath(); ctx.fill()
      line([[256, 130], [298, 206], [256, 282], [214, 206], [256, 130]], gold, 8)
    } else if (role === 'mage') {
      line([[159, 512], [187, 157], [256, 94], [325, 157], [353, 512]], '#a580bd', 17)
      line([[256, 161], [294, 226], [256, 284], [218, 226], [256, 161]], gold, 10)
      dot(256, 226, 15, '#ccb6ff')
      line([[57, 378], [454, 378]], '#252034', 38)
      ctx.strokeStyle = gold; ctx.lineWidth = 9
      ctx.strokeRect(232, 355, 48, 46)
    } else if (role === 'engineer') {
      // Heavy leather workshop apron, faction neckerchief, cross-strap & brass gear badge
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.moveTo(156, 0); ctx.lineTo(256, 118); ctx.lineTo(356, 0); ctx.closePath()
      ctx.fill()
      line([[156, 0], [256, 118], [356, 0]], '#3b2416', 10)
      // Leather apron bib & lower body
      ctx.fillStyle = '#5c3a23'
      ctx.fillRect(114, 152, 284, 300)
      ctx.strokeStyle = '#9e754a'
      ctx.lineWidth = 6
      ctx.strokeRect(126, 164, 260, 276)
      // Leather suspender straps
      line([[148, 8], [148, 164]], '#472c1a', 26)
      line([[364, 8], [364, 164]], '#472c1a', 26)
      dot(148, 164, 11, gold)
      dot(364, 164, 11, gold)
      // Brass gear emblem on chest
      dot(256, 256, 42, gold)
      for (let tooth = 0; tooth < 8; tooth += 1) {
        const a = tooth * Math.PI / 4
        line([[256 + Math.cos(a) * 34, 256 + Math.sin(a) * 34], [256 + Math.cos(a) * 52, 256 + Math.sin(a) * 52]], gold, 14)
      }
      dot(256, 256, 18, '#5c3a23')
      // Front tool pocket with wrench handle peeking out
      ctx.fillStyle = '#472c1a'
      ctx.fillRect(162, 336, 188, 92)
      ctx.strokeStyle = '#9e754a'
      ctx.lineWidth = 5
      ctx.strokeRect(162, 336, 188, 92)
      line([[308, 304], [326, 356]], '#cbd5e1', 14)
      dot(304, 298, 12, '#cbd5e1')
    } else if (role === 'archer') {
      line([[78, 0], [413, 460]], '#1f302a', 59)
      line([[78, 0], [413, 460]], '#815a39', 42)
      line([[66, 0], [401, 460]], '#b28b55', 3)
      line([[90, 0], [425, 460]], '#b28b55', 3)
      ctx.save(); ctx.translate(266, 255); ctx.rotate(-.63)
      ctx.strokeStyle = gold; ctx.lineWidth = 9; ctx.strokeRect(-32, -28, 64, 56)
      ctx.restore()
      line([[276, 60], [301, 107], [280, 157]], '#bca877', 5)
      for (let i = 0; i < 4; i++) {
        const y = 145 + i * 30
        line([[149, y], [195, y + 19], [149, y + 34]], '#d4bf8c', 5)
      }
    } else {
      for (const x of [112, 400]) {
        ctx.fillStyle = '#233b57'; ctx.fillRect(x - 37, 0, 74, 512)
        line([[x - 28, 0], [x - 28, 512]], gold, 5)
        line([[x + 28, 0], [x + 28, 512]], gold, 5)
        for (let y = 130; y < 500; y += 80) {
          line([[x, y - 20], [x + 14, y], [x, y + 20], [x - 14, y], [x, y - 20]], gold, 4)
        }
      }
      dot(256, 154, 31, gold)
      dot(256, 154, 22, '#273e57')
      line([[256, 132], [256, 176]], '#d7c899', 4)
      line([[234, 154], [278, 154]], '#d7c899', 4)
      for (const x of [205, 256, 307]) line([[x, 289], [x - 8, 421]], '#b5a78a', 3)
    }
    ctx.fillStyle = '#352e29'; ctx.fillRect(0, 444, 512, 57)
    line([[0, 451], [512, 451]], '#aa8757', 3)
    ctx.fillStyle = gold; ctx.fillRect(224, 450, 64, 43)
    ctx.fillStyle = '#392e26'; ctx.fillRect(237, 459, 38, 25)
    dot(398, 86, 21, accent)
    dot(398, 86, 8, gold)
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  cache.set(key, texture)
  return texture
}
