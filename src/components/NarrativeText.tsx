import type { ReactNode } from 'react'
import type { NarrativeReference, NarrativeTarget } from '../lib/narrativeReference'

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const AnnotatedText = ({ text, references, onSelectReference }: {
  text: string
  references: NarrativeReference[]
  onSelectReference: (target: NarrativeTarget) => void
}) => {
  if (references.length === 0) return text
  const referenceByName = new Map(references.map(reference => [reference.name, reference]))
  const pattern = new RegExp(`(${references.map(reference => escapeRegExp(reference.name)).join('|')})`, 'g')
  return text.split(pattern).map((part, index): ReactNode => {
    const reference = referenceByName.get(part)
    if (!reference) return part
    return <button type="button" className={`narrative-reference ${reference.target.kind}`}
      aria-pressed={Boolean(reference.selected)} title={`${reference.details}\n点击选中并定位 / Select and locate`}
      onClick={() => onSelectReference(reference.target)} key={`${part}-${index}`}>{part}</button>
  })
}
