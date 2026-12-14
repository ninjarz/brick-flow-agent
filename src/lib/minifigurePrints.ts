import { CanvasTexture, SRGBColorSpace } from 'three'
import { getMinifigureCostume } from './minifigureCostumes'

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

// Match the painted face to the head mould and distant figure.
export const rakeWarriorComplexion = {
  skin: '#f3c3a9',
  snout: '#e5a396',
  ears: '#eeb19e',
} as const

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
  const costume = getMinifigureCostume(role)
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
    const brow = costume ? costume.brow : role === 'priest' || role === 'court-wizard' || role === 'wanderer-beggar' || role === 'shade' || role === 'archmage'
      ? '#cbd5e1'
      : role === 'monkey-king' ? '#7c2d12'
        : role === 'rake-warrior' || role === 'potions-master' || role === 'gryffindor-wizard' ? '#18181b'
          : role === 'enchantress' || role === 'dark-wizard' ? '#1e1b4b'
            : '#553b2d'
    const browW = role === 'earth-god' ? 23
      : role === 'priest' || role === 'rake-warrior' || role === 'court-wizard' || role === 'wanderer-beggar' || role === 'archmage' ? 14 : 11

    // Subtle role traits (freckles, lashes, stubble, priest beard, monkey mask, cinnabar mark)
    if (role === 'monkey-king') {
      // Russet monkey fur backdrop with classic heart-shaped peach face mask
      ctx.fillStyle = '#c6894b'
      ctx.fillRect(0, 0, 512, 512)
      ctx.fillStyle = '#f2c69c'
      ctx.beginPath()
      ctx.ellipse(188, 224, 96, 86, 0, 0, Math.PI * 2)
      ctx.ellipse(324, 224, 96, 86, 0, 0, Math.PI * 2)
      ctx.ellipse(256, 314, 114, 92, 0, 0, Math.PI * 2)
      ctx.fill()
      // Subtle cheek fur tufts
      line([[98, 280], [128, 294]], '#9a5b2c', 10)
      line([[414, 280], [384, 294]], '#9a5b2c', 10)
    } else if (role === 'rake-warrior') {
      // The painted expression uses the same warm peach as the head mould.
      ctx.fillStyle = rakeWarriorComplexion.skin
      ctx.fillRect(0, 0, 512, 512)
    } else if (role === 'fan-princess') {
      // Crimson cinnabar forehead ornament (花钿)
      ctx.fillStyle = '#e11d48'
      ctx.beginPath()
      ctx.moveTo(256, 134); ctx.lineTo(270, 156); ctx.lineTo(256, 178); ctx.lineTo(242, 156)
      ctx.closePath(); ctx.fill()
    } else if (role === 'court-wizard') {
      // Long flowing white wizard beard & mustache (梅林白须)
      line([[176, 356], [256, 424], [336, 356]], '#f1f5f9', 30)
      line([[204, 304], [256, 292], [308, 304]], '#e2e8f0', 14)
    } else if (role === 'crowned-knight') {
      // Noble trimmed royal beard
      line([[194, 368], [256, 394], [318, 368]], '#6b4226', 14)
    } else if (role === 'wanderer-hero') {
      // Short weathered Greek sea-king beard & mustache (短须)
      line([[184, 344], [216, 386], [256, 400], [296, 386], [328, 344]], '#4a2e1b', 20)
      line([[210, 294], [256, 286], [302, 294]], '#4a2e1b', 11)
    } else if (role === 'wanderer-beggar') {
      // Aged crow's-feet wrinkles & long white beard framing mouth (白须)
      line([[114, 218], [134, 228]], '#a68263', 5)
      line([[112, 246], [134, 244]], '#a68263', 5)
      line([[398, 218], [378, 228]], '#a68263', 5)
      line([[400, 246], [378, 244]], '#a68263', 5)
      line([[172, 352], [256, 434], [340, 352]], '#f1f5f9', 34)
      line([[202, 298], [256, 288], [310, 298]], '#e2e8f0', 14)
    } else if (role === 'shade') {
      // Spectral pale underworld mist backdrop & faint ancient beard wisps
      ctx.fillStyle = 'rgba(219, 234, 254, 0.45)'
      ctx.fillRect(0, 0, 512, 512)
      line([[196, 362], [256, 412], [316, 362]], 'rgba(241, 245, 249, 0.85)', 22)
    } else if (role === 'earth-god') {
      // Silver whiskers around the mouth leave space for talking and blinking.
      for (const sign of [-1, 1]) {
        line([[256 + sign * 118, 232], [256 + sign * 138, 223]], '#ac7951', 6)
        line([[256 + sign * 116, 245], [256 + sign * 140, 249]], '#ac7951', 6)
        line([[256 + sign * 12, 285], [256 + sign * 68, 301], [256 + sign * 96, 342], [256 + sign * 122, 352]], '#fff7de', 24)
      }
    } else if (role === 'pilgrim-monk') {
      dot(256, 121, 13, '#bb3225')
    } else if (role === 'gryffindor-wizard') {
      // Iconic round spectacles (圆框眼镜) & subtle forehead lightning mark
      ctx.strokeStyle = '#18181b'; ctx.lineWidth = 10
      ctx.beginPath(); ctx.arc(173, 232, 50, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(339, 232, 50, 0, Math.PI * 2); ctx.stroke()
      line([[223, 232], [289, 232]], '#18181b', 9)
      line([[298, 108], [284, 134], [302, 142], [286, 168]], '#b91c1c', 7)
    } else if (role === 'archmage') {
      // Half-moon spectacles & long silver-white wizard beard
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 7
      ctx.beginPath(); ctx.arc(173, 236, 42, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke()
      ctx.beginPath(); ctx.arc(339, 236, 42, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke()
      line([[214, 242], [298, 242]], '#94a3b8', 6)
      line([[168, 348], [256, 444], [344, 348]], '#f8fafc', 36)
      line([[202, 300], [256, 288], [310, 300]], '#e2e8f0', 14)
    } else if (role === 'potions-master') {
      // Stern pale cheek contours & sharp gaze
      line([[124, 282], [148, 336]], '#b08968', 5)
      line([[388, 282], [364, 336]], '#b08968', 5)
    } else if (role === 'lake-spirit') {
      // Soft aqua cheek shimmer
      ctx.fillStyle = 'rgba(125, 211, 252, 0.35)'
      for (const x of [132, 380]) {
        ctx.beginPath(); ctx.ellipse(x, 284, 32, 16, 0, 0, Math.PI * 2); ctx.fill()
      }
    } else if (role === 'archer') {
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

    if (role === 'skeleton' || role === 'bone-demon') {
      // Classic LEGO skull face with hollow sockets, triangular nose cavity, and grinning teeth
      ctx.fillStyle = role === 'bone-demon' ? '#e5e7eb' : '#e8e4d8'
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
          const glint = role === 'bone-demon' ? '#67e8f9' : accent
          dot(174, 230, 11, glint)
          dot(338, 230, 11, glint)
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
      if (role === 'archer' || role === 'fan-princess' || role === 'enchantress' || role === 'lake-spirit' || role === 'scholar-witch') {
        line([[152, 224], [136, 212]], ink, 7)
        line([[360, 224], [376, 212]], ink, 7)
      }
      if (role === 'monkey-king') {
        // Golden fiery iris ring (火眼金睛)
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 6
        ctx.beginPath(); ctx.arc(173, 232, 28, 0, Math.PI * 2); ctx.stroke()
        ctx.beginPath(); ctx.arc(339, 232, 28, 0, Math.PI * 2); ctx.stroke()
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
    if (role === 'ginger-student') {
      for (const [x, y] of [[116, 274], [140, 301], [162, 280], [349, 282], [371, 304], [392, 273]]) {
        dot(x, y, 7, '#a14c29')
      }
    }
  } else {
    ctx.fillStyle = costume ? costume.shirt : role === 'skeleton' ? '#e8e4d8'
      : role === 'bone-demon' ? '#e2e8f0'
        : role === 'monkey-king' ? '#d9a441'
          : role === 'rake-warrior' ? '#2e5d74'
            : role === 'disguise-villager' ? '#a68a64'
              : role === 'fan-princess' ? '#0f766e'
                : role === 'crowned-knight' ? '#1e3a5f'
                  : role === 'court-wizard' ? '#4b6584'
                    : role === 'enchantress' ? '#4c1d95'
                      : role === 'grail-knight' ? '#f8fafc'
                        : role === 'lake-spirit' ? '#e0f2fe'
                          : role === 'heavy-knight' ? (accent === '#b52b24' ? '#1f2937' : '#cbd5e1')
                            : role === 'engineer' ? '#b89566'
                              : role === 'mage' ? '#413361'
                                : role === 'knight' ? '#6b2330'
                                  : role === 'pikeman' ? '#3b4856'
                                    : role === 'archer' ? '#345745'
                                      : '#e7ddc1'
    ctx.fillRect(0, 0, 512, 512)
    if (role === 'skeleton' || role === 'bone-demon') {
      // Skeletal ribcage print (bone-demon drapes tattered white shroud over the ribs)
      const boneDark = '#232730'
      ctx.fillStyle = boneDark
      ctx.fillRect(88, 92, 336, 320)
      ctx.fillStyle = role === 'bone-demon' ? '#e5e7eb' : '#e8e4d8'
      ctx.fillRect(236, 62, 40, 384)
      for (const ry of [128, 194, 260, 326]) {
        line([[110, ry], [234, ry + 12]], role === 'bone-demon' ? '#e5e7eb' : '#e8e4d8', 28)
        line([[402, ry], [278, ry + 12]], role === 'bone-demon' ? '#e5e7eb' : '#e8e4d8', 28)
      }
      if (role === 'bone-demon') {
        // Tattered white shroud draped diagonally across chest
        ctx.fillStyle = '#f8fafc'
        ctx.beginPath()
        ctx.moveTo(0, 0); ctx.lineTo(220, 0); ctx.lineTo(132, 420); ctx.lineTo(0, 380); ctx.closePath(); ctx.fill()
        ctx.beginPath()
        ctx.moveTo(512, 0); ctx.lineTo(310, 0); ctx.lineTo(418, 456); ctx.lineTo(512, 430); ctx.closePath(); ctx.fill()
        line([[220, 0], [132, 420]], '#94a3b8', 8)
        line([[310, 0], [418, 456]], '#94a3b8', 8)
      } else {
        line([[96, 18], [416, 444]], accent, 24)
        line([[96, 18], [416, 444]], gold, 5)
      }
    } else if (role === 'monkey-king') {
      // Cotton robe with crossed lapels, crimson neck scarf & tiger-pelt waist wrap
      line([[128, 0], [312, 232]], '#92400e', 26)
      line([[384, 0], [204, 224]], '#78350f', 26)
      // Crimson scarf knot
      ctx.fillStyle = '#dc2626'
      ctx.beginPath(); ctx.moveTo(148, 0); ctx.lineTo(256, 98); ctx.lineTo(364, 0); ctx.closePath(); ctx.fill()
      line([[256, 90], [296, 194]], '#dc2626', 28)
      line([[256, 90], [220, 184]], '#b91c1c', 22)
      // Tiger-skin lower wrap with dark stripes
      ctx.fillStyle = '#f59e0b'
      ctx.fillRect(0, 336, 512, 176)
      for (const sx of [56, 144, 232, 324, 412]) {
        line([[sx, 352], [sx + 34, 418], [sx + 8, 492]], '#292524', 18)
      }
      ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 330, 512, 28)
      line([[0, 344], [512, 344]], gold, 6)
    } else if (role === 'rake-warrior') {
      // Blue-teal cotton cross-collar robe (青蓝布直裰) & wide sash
      line([[120, 0], [338, 250]], '#163040', 30)
      line([[392, 0], [218, 198]], '#1e3a4c', 26)
      line([[120, 0], [338, 250]], '#60a5fa', 5)
      // Wide knotted belt & round belly drape
      ctx.fillStyle = '#78350f'; ctx.fillRect(0, 376, 512, 64)
      line([[0, 392], [512, 392]], '#b45309', 8)
      line([[0, 424], [512, 424]], '#b45309', 8)
      dot(256, 408, 30, '#92400e')
      line([[256, 428], [222, 504]], '#78350f', 22)
      line([[256, 428], [290, 504]], '#78350f', 22)
    } else if (role === 'disguise-villager') {
      // Homespun linen rustic tunic with cloth cross-collar & drawstring belt
      line([[132, 0], [320, 220]], '#6b4f35', 22)
      line([[380, 0], [214, 190]], '#5c422c', 22)
      ctx.fillStyle = '#8b6f4e'; ctx.fillRect(108, 272, 106, 94)
      ctx.strokeStyle = '#5c422c'; ctx.lineWidth = 5; ctx.strokeRect(108, 272, 106, 94)
      ctx.fillStyle = '#6b4f35'; ctx.fillRect(0, 412, 512, 46)
      line([[256, 434], [230, 502]], '#8c6d4f', 14)
      line([[256, 434], [282, 502]], '#8c6d4f', 14)
    } else if (role === 'fan-princess') {
      // Jade-teal cloud robe (云袍) with white silk lapels, golden cloud scrolls & crimson waist sash
      line([[130, 0], [332, 236]], '#f8fafc', 30)
      line([[382, 0], [216, 196]], '#f8fafc', 26)
      line([[130, 0], [332, 236]], gold, 6)
      // Swirling golden cloud motifs
      for (const [cx, cy] of [[150, 260], [362, 240], [256, 316]]) {
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 8
        ctx.beginPath(); ctx.arc(cx - 18, cy, 20, Math.PI * 0.5, Math.PI * 1.9); ctx.stroke()
        ctx.beginPath(); ctx.arc(cx + 16, cy - 6, 16, Math.PI * 0.9, Math.PI * 2.2); ctx.stroke()
      }
      // Crimson silk waist sash & jade pendant
      ctx.fillStyle = '#be123c'; ctx.fillRect(0, 388, 512, 58)
      line([[0, 396], [512, 396]], gold, 6)
      line([[0, 438], [512, 438]], gold, 6)
      dot(256, 418, 24, '#2dd4bf')
      dot(256, 418, 12, gold)
    } else if (role === 'crowned-knight') {
      // Deep blue royal surcoat over silver plate collar with golden dragon/crown crest
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(0, 0, 512, 74)
      line([[0, 74], [512, 74]], gold, 10)
      // Golden royal crown & heraldic wings crest on chest
      line([[186, 198], [202, 146], [234, 174], [256, 134], [278, 174], [310, 146], [326, 198], [186, 198]], '#facc15', 11)
      ctx.fillStyle = '#facc15'
      ctx.beginPath(); ctx.moveTo(256, 224); ctx.lineTo(312, 294); ctx.lineTo(256, 368); ctx.lineTo(200, 294); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#1e3a5f'
      ctx.beginPath(); ctx.moveTo(256, 250); ctx.lineTo(286, 294); ctx.lineTo(256, 338); ctx.lineTo(226, 294); ctx.closePath(); ctx.fill()
      // Royal gold-buckled belt
      ctx.fillStyle = '#451a03'; ctx.fillRect(0, 414, 512, 56)
      line([[0, 422], [512, 422]], gold, 6)
      ctx.fillStyle = '#facc15'; ctx.fillRect(220, 418, 72, 48)
    } else if (role === 'court-wizard') {
      // Slate gray-blue sage robe with silver trim and woven cloth sash
      line([[140, 0], [256, 118], [372, 0]], '#cbd5e1', 16)
      line([[256, 118], [256, 512]], '#94a3b8', 12)
      line([[184, 162], [166, 512]], '#334155', 8)
      line([[328, 162], [346, 512]], '#334155', 8)
      ctx.fillStyle = '#334155'; ctx.fillRect(0, 386, 512, 54)
      line([[0, 396], [512, 396]], '#cbd5e1', 5)
      line([[0, 430], [512, 430]], '#cbd5e1', 5)
    } else if (role === 'enchantress') {
      // Deep purple gown with silver filigree neckline, violet gem & dark corset lacing
      line([[136, 0], [256, 126], [376, 0]], '#e2e8f0', 14)
      dot(256, 146, 22, '#c084fc')
      dot(256, 146, 10, '#f8fafc')
      ctx.fillStyle = '#1e1b4b'; ctx.fillRect(184, 210, 144, 240)
      for (let y = 236; y <= 410; y += 38) {
        line([[196, y], [316, y + 20]], '#cbd5e1', 6)
        line([[316, y], [196, y + 20]], '#cbd5e1', 6)
      }
    } else if (role === 'grail-knight') {
      // Pure white surcoat with bold crimson Grail cross & silver chainmail shoulders
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(0, 0, 512, 58)
      line([[0, 58], [512, 58]], '#475569', 6)
      ctx.fillStyle = '#dc2626'
      ctx.fillRect(224, 92, 64, 316)
      ctx.fillRect(114, 194, 284, 62)
      // Leather sword belt
      ctx.fillStyle = '#5c3a23'; ctx.fillRect(0, 424, 512, 48)
      ctx.fillStyle = gold; ctx.fillRect(228, 428, 56, 40)
    } else if (role === 'lake-spirit') {
      // Pale blue-white silk gown with shimmering silver wave scrolls
      line([[148, 0], [256, 104], [364, 0]], '#f8fafc', 18)
      for (const y of [196, 284, 372]) {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 8
        ctx.beginPath()
        for (let x = 40; x <= 472; x += 24) {
          const wy = y + Math.sin(x * 0.04) * 14
          if (x === 40) ctx.moveTo(x, wy); else ctx.lineTo(x, wy)
        }
        ctx.stroke()
      }
      dot(256, 144, 18, '#7dd3fc')
      dot(256, 144, 8, '#ffffff')
    } else if (role === 'heavy-knight') {
      // Full articulated plate cuirass with faction heraldic surcoat stripe
      const isBlackArmor = accent === '#b52b24'
      const plateLine = isBlackArmor ? '#475569' : '#64748b'
      const rivetColor = isBlackArmor ? '#94a3b8' : '#f8fafc'
      line([[96, 44], [416, 44]], plateLine, 12)
      line([[256, 44], [256, 420]], plateLine, 10)
      for (const y of [150, 250, 340]) {
        line([[74, y], [256, y + 22], [438, y]], plateLine, 10)
      }
      // Heraldic diagonal baldric in faction accent
      line([[92, 16], [420, 430]], accent, 34)
      line([[92, 16], [420, 430]], gold, 6)
      for (const [rx, ry] of [[126, 110], [386, 110], [126, 300], [386, 300]]) dot(rx, ry, 8, rivetColor)
      ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 424, 512, 52)
      ctx.fillStyle = gold; ctx.fillRect(224, 428, 64, 44)
    } else if (role === 'wanderer-hero') {
      // Greek bronze cuirass with pearl-gold circular pectoral disc, shoulder straps & crimson-brown waist belt
      line([[128, 0], [148, 134]], '#d4a24c', 28)
      line([[384, 0], [364, 134]], '#d4a24c', 28)
      // Sculpted muscle-cuirass rib contours
      line([[122, 168], [256, 206], [390, 168]], '#7c4d1f', 10)
      line([[154, 272], [256, 296], [358, 272]], '#7c4d1f', 8)
      // Prominent pearl-gold circular chest medallion (pearl-gold 圆片)
      dot(256, 210, 72, '#e2b857')
      dot(256, 210, 54, '#b58342')
      dot(256, 210, 32, '#facc15')
      // Red-brown leather pteruges belt & bronze buckle
      ctx.fillStyle = '#7c2d12'; ctx.fillRect(0, 392, 512, 64)
      line([[0, 400], [512, 400]], '#e2b857', 7)
      line([[0, 448], [512, 448]], '#e2b857', 7)
      ctx.fillStyle = '#e2b857'; ctx.fillRect(224, 398, 64, 52)
      for (const sx of [96, 176, 336, 416]) {
        ctx.fillStyle = '#6b2814'; ctx.fillRect(sx - 18, 456, 36, 56)
      }
    } else if (role === 'wanderer-beggar') {
      // Patched, worn gray-brown beggar cloak & rope belt
      line([[132, 0], [296, 212]], '#4a3f37', 24)
      line([[380, 0], [218, 186]], '#3f352e', 22)
      // Stitched cloth patches
      ctx.fillStyle = '#7c6a5a'; ctx.fillRect(98, 224, 114, 96)
      ctx.strokeStyle = '#3f352e'; ctx.lineWidth = 5; ctx.strokeRect(98, 224, 114, 96)
      ctx.fillStyle = '#5c4e43'; ctx.fillRect(306, 152, 92, 84)
      ctx.strokeRect(306, 152, 92, 84)
      // Frayed hem & knotted rope belt
      ctx.fillStyle = '#8b7355'; ctx.fillRect(0, 398, 512, 44)
      for (let x = 24; x < 500; x += 36) line([[x, 398], [x + 18, 442]], '#5c4a36', 6)
      line([[256, 422], [232, 498]], '#8b7355', 14)
      line([[256, 422], [282, 498]], '#8b7355', 14)
    } else if (role === 'shade') {
      // Translucent pale spectral Greek chiton folds
      line([[148, 0], [256, 108], [364, 0]], 'rgba(248, 250, 252, 0.85)', 18)
      for (const x of [156, 214, 256, 298, 356]) {
        line([[x, 128], [x - 10, 492]], 'rgba(186, 230, 253, 0.65)', 10)
      }
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)'; ctx.fillRect(0, 396, 512, 36)
    } else if (role === 'ginger-student') {
      // A knitted V-neck, loosened school tie and a little chequered badge.
      ctx.fillStyle = '#fff6df'
      ctx.beginPath(); ctx.moveTo(110, 0); ctx.lineTo(256, 202); ctx.lineTo(402, 0); ctx.closePath(); ctx.fill()
      line([[256, 18], [256, 162]], '#ad2423', 52)
      for (const y of [60, 114]) line([[235, y], [277, y - 16]], '#ffbf36', 12)
      line([[110, 0], [256, 202], [402, 0]], '#4d1924', 24)
      line([[110, 0], [256, 202], [402, 0]], '#f5bf58', 8)
      line([[0, 442], [512, 442]], '#4d1924', 46)
      line([[0, 442], [512, 442]], '#f5bf58', 8)
      ctx.fillStyle = '#f5bf58'; ctx.fillRect(336, 214, 66, 66)
      ctx.fillStyle = '#382331'; ctx.fillRect(336, 214, 33, 33); ctx.fillRect(369, 247, 33, 33)
    } else if (role === 'earth-god') {
      line([[92, 0], [288, 354]], '#103c36', 44)
      line([[420, 0], [216, 354]], '#103c36', 44)
      line([[420, 0], [216, 354]], gold, 8)
      for (const x of [90, 422]) {
        line([[x - 40, 296], [x, 224], [x + 40, 296], [x - 40, 296]], '#f5ce76', 11)
      }
      ctx.fillStyle = '#533526'; ctx.fillRect(0, 364, 512, 76)
      for (const x of [58, 144, 368, 454]) dot(x, 402, 12, gold)
      dot(256, 402, 53, gold); dot(256, 402, 35, '#99d6ab')
    } else if (role === 'pilgrim-monk') {
      // Stitched red kasaya across one shoulder, with saffron collar and mala.
      ctx.fillStyle = '#b52721'; ctx.fillRect(0, 0, 512, 512)
      for (const x of [80, 256, 432]) line([[x, 0], [x, 512]], gold, 9)
      for (const y of [94, 234, 374]) line([[0, y], [512, y]], gold, 9)
      ctx.fillStyle = '#eda63d'
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(428, 0); ctx.lineTo(0, 346); ctx.closePath(); ctx.fill()
      line([[428, 0], [0, 346]], '#ffe096', 22)
      for (let i = 0; i <= 12; i++) {
        const a = i * Math.PI / 12
        dot(256 + 148 * Math.cos(a), 32 + 218 * Math.sin(a), 18, '#4e2a20')
      }
      dot(256, 282, 24, '#ffcd57')
    } else if (role === 'gryffindor-wizard') {
      // Black school robe over gray jumper, crimson-gold striped scarf & house crest
      ctx.fillStyle = '#e2e8f0'
      ctx.beginPath(); ctx.moveTo(164, 0); ctx.lineTo(256, 132); ctx.lineTo(348, 0); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#475569'; ctx.fillRect(172, 126, 168, 310)
      // Crimson & gold striped scarf draped across collar and chest
      ctx.fillStyle = '#b91c1c'; ctx.fillRect(108, 28, 296, 62)
      ctx.fillStyle = '#eab308'; ctx.fillRect(108, 44, 296, 14); ctx.fillRect(108, 70, 296, 12)
      ctx.fillStyle = '#b91c1c'; ctx.fillRect(284, 88, 66, 256)
      for (const sy of [126, 186, 246, 306]) { ctx.fillStyle = '#eab308'; ctx.fillRect(284, sy, 66, 22) }
      // Gryffindor house shield crest on left chest
      dot(150, 198, 28, '#b91c1c'); dot(150, 198, 14, '#facc15')
      line([[170, 0], [170, 512]], '#0f172a', 14)
      line([[342, 0], [342, 512]], '#0f172a', 14)
    } else if (role === 'scholar-witch') {
      // Black school robe, crisp white blouse, crimson-gold tie & house emblem
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath(); ctx.moveTo(160, 0); ctx.lineTo(256, 140); ctx.lineTo(352, 0); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#475569'; ctx.fillRect(176, 134, 160, 300)
      // Crimson & gold striped tie
      ctx.fillStyle = '#b91c1c'
      ctx.beginPath(); ctx.moveTo(234, 66); ctx.lineTo(278, 66); ctx.lineTo(286, 252); ctx.lineTo(256, 292); ctx.lineTo(226, 252); ctx.closePath(); ctx.fill()
      for (const ty of [112, 168, 224]) line([[230, ty], [282, ty - 14]], '#eab308', 11)
      // Robe lapels & silver clasp
      line([[168, 0], [168, 512]], '#0f172a', 16)
      line([[344, 0], [344, 512]], '#0f172a', 16)
      dot(256, 62, 16, '#eab308')
    } else if (role === 'archmage') {
      // Silver-purple ceremonial robe with golden moon-and-star trim
      line([[132, 0], [256, 128], [380, 0]], '#e2e8f0', 22)
      line([[256, 128], [256, 512]], gold, 16)
      for (const [sx, sy] of [[146, 210], [366, 210], [156, 338], [356, 338]]) {
        dot(sx, sy, 18, '#facc15')
        dot(sx, sy, 8, '#fef9c3')
      }
      ctx.fillStyle = '#4c1d95'; ctx.fillRect(0, 396, 512, 54)
      line([[0, 404], [512, 404]], gold, 7)
      line([[0, 442], [512, 442]], gold, 7)
    } else if (role === 'potions-master') {
      // High-collared jet-black frock coat with vertical silver buttons
      line([[132, 0], [256, 98], [380, 0]], '#334155', 22)
      line([[256, 98], [256, 512]], '#1e293b', 14)
      for (let by = 132; by <= 440; by += 52) {
        dot(256, by, 10, '#cbd5e1')
      }
      ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 412, 512, 44)
      line([[0, 418], [512, 418]], '#10b981', 5)
    } else if (role === 'dark-wizard') {
      // Deep purple robe with dark crimson sash & arcane silver brooch
      line([[134, 0], [256, 134], [378, 0]], '#9333ea', 18)
      dot(256, 152, 24, '#7f1d1d')
      dot(256, 152, 11, '#a855f7')
      line([[186, 198], [164, 512]], '#1e1b4b', 12)
      line([[326, 198], [348, 512]], '#1e1b4b', 12)
      ctx.fillStyle = '#4c1d95'; ctx.fillRect(0, 398, 512, 52)
      line([[0, 408], [512, 408]], '#c084fc', 6)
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
