import { useStore } from '../store'

export async function copyNoteLink(url: string) {
  const { toast } = useStore.getState()
  try {
    await navigator.clipboard.writeText(url)
    toast('Ссылка на заметку скопирована')
  } catch {
    // Браузер не дал доступ к буферу: показываем адрес, чтобы его можно было выделить
    toast('Скопируйте ссылку: ' + url, { duration: 15000 })
  }
}
