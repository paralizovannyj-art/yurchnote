export function posBetween(a: number | undefined, b: number | undefined): number {
  if (a === undefined && b === undefined) return 1
  if (a === undefined) return (b as number) - 1
  if (b === undefined) return a + 1
  return (a + b) / 2
}
export const uid = () => crypto.randomUUID()
