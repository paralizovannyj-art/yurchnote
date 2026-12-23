import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'

/** Мышью тащим сразу, пальцем — после удержания, чтобы касания прокручивали страницу. */
export function useDragSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  )
}
