import { lazy, Suspense, type ComponentProps } from 'react'
import type { RichDocEditor as RichDocEditorType } from './RichDocEditor'

export type { DocHeading, RichEditorHandle } from './RichDocEditor'

const Inner = lazy(() => import('./RichDocEditor').then((m) => ({ default: m.RichDocEditor })))

export function LazyRichDocEditor(props: ComponentProps<typeof RichDocEditorType>) {
  return (
    <Suspense fallback={<div className={`rich-editor-skeleton variant-${props.variant ?? 'document'}`} />}>
      <Inner {...props} />
    </Suspense>
  )
}
