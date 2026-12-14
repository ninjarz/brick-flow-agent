import { createContext } from 'react'

// The catalog and the canvas share the same bounded LDraw download queue.
export const DeferBrickGlyphs = createContext(false)
