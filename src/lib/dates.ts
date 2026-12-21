import { formatDistanceToNow } from 'date-fns'
import { ru } from 'date-fns/locale'

export function relTime(iso: string) {
  const ts = Math.min(new Date(iso).getTime(), Date.now())
  return formatDistanceToNow(new Date(ts), { addSuffix: true, locale: ru })
}
