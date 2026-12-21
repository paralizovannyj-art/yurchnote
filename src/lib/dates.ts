import { format, formatDistanceToNow, parseISO, isValid, differenceInCalendarDays } from 'date-fns'
import { ru } from 'date-fns/locale'

export const toDate = (s: string | null | undefined) => {
  if (!s) return null
  const d = parseISO(s)
  return isValid(d) ? d : null
}
export const todayStr = () => format(new Date(), 'yyyy-MM-dd')

export function fmtShort(s: string | null) {
  const d = toDate(s)
  return d ? format(d, 'd MMM', { locale: ru }) : ''
}
export function isOverdue(s: string | null) {
  const d = toDate(s)
  return !!d && differenceInCalendarDays(d, new Date()) < 0
}
export function relTime(iso: string) {
  const ts = Math.min(new Date(iso).getTime(), Date.now())
  return formatDistanceToNow(new Date(ts), { addSuffix: true, locale: ru })
}
export const daysBetween = (a: Date, b: Date) => differenceInCalendarDays(b, a)
