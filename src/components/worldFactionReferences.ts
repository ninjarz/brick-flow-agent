// Check nested eligibility conditions as well as action nodes, including
// the previous snapshot of immutable story graphs carried by a project.
export function referencesFaction(value: unknown, id: string): boolean {
  if (!value || typeof value !== 'object') return false
  const obj = value as Record<string, unknown>
  if (obj.factionId === id || (obj.type === 'set-faction-relation' && (obj.a === id || obj.b === id))) return true
  return Object.values(obj).some(child => referencesFaction(child, id))
}
