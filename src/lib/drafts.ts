const PREFIX = 'yurchnote-comment-draft:'

export function loadDraft(key: string): string {
  try {
    return localStorage.getItem(PREFIX + key) ?? ''
  } catch {
    return ''
  }
}

export function saveDraft(key: string, text: string): void {
  try {
    if (text.trim()) localStorage.setItem(PREFIX + key, text)
    else localStorage.removeItem(PREFIX + key)
  } catch {
    // хранилище переполнено — черновик живёт только до закрытия задачи
  }
}

export function clearDraft(key: string): void {
  saveDraft(key, '')
}
