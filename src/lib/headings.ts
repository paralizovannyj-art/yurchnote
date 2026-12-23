export interface DocHeading {
  id: string
  level: number
  text: string
  pos: number
}

/** Плавно прокручивает к заголовку так, чтобы его не закрывал липкий тулбар. Свёрнутые спойлеры раскрывает. */
export function scrollToHeading(el: HTMLElement) {
  const closed: HTMLElement[] = []
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.classList.contains('doc-toggle') && !p.classList.contains('is-open')) closed.unshift(p)
  }
  if (closed.length > 0) {
    closed.forEach((t) => t.querySelector<HTMLElement>('.doc-toggle-arrow')?.click())
    setTimeout(() => scrollNow(el), 80)
    return
  }
  scrollNow(el)
}

function scrollNow(el: HTMLElement) {
  let box = el.parentElement
  while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) {
    box = box.parentElement
  }
  if (!box) return
  const bar = el.closest('.rich-editor')?.querySelector<HTMLElement>(':scope > .rich-toolbar')
  const px = (v: string) => parseFloat(v) || 0
  // Липкий тулбар отсчитывает свой top от внутреннего отступа прокручиваемого блока
  const gap = 14 + (bar ? px(getComputedStyle(box).paddingTop) + px(getComputedStyle(bar).top) + bar.offsetHeight : 0)
  const top = box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - gap
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  box.scrollTo({ top, behavior: calm ? 'auto' : 'smooth' })
}
