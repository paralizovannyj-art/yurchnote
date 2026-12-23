import type { DocHeading } from '../lib/headings'

/** Содержимое блока «Оглавление»: общее для редактора и просмотра. Только строчные теги — может стоять внутри абзаца. */
export function TocList({ headings, onPick }: { headings: DocHeading[]; onPick: (index: number) => void }) {
  const base = headings.reduce((min, h) => Math.min(min, h.level), 3)
  return (
    <>
      <span className="doc-toc-title">Оглавление</span>
      {headings.length === 0 && <span className="doc-toc-empty">Добавьте заголовки H1–H3</span>}
      {headings.map((h, i) => (
        <button key={i} type="button" className={`doc-toc-item depth-${h.level - base}`} onClick={() => onPick(i)}>
          {h.text}
        </button>
      ))}
    </>
  )
}
