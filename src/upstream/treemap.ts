// Adapted from bowenliang123/dsh-context @ 6d72688, Apache-2.0 (see NOTICE).
// Extracted the layout only. The viewer provides its own Codex nodes.
interface MapBox {
  x: number
  y: number
  w: number
  h: number
}
interface Laid<T> {
  item: T
  rect: MapBox
}

export function squarify<T extends { tokens: number }>(items: readonly T[], box: MapBox): Laid<T>[] {
  const sized = items.filter((it) => it.tokens > 0)
  sized.sort((a, b) => b.tokens - a.tokens)
  let total = 0
  for (const it of sized) total += it.tokens
  if (total <= 0 || box.w <= 0 || box.h <= 0) return []
  const scale = (box.w * box.h) / total
  const entries = sized.map((it) => ({ it, a: it.tokens * scale }))
  const out: Laid<T>[] = []
  let rem: MapBox = { ...box }
  let row: typeof entries = []

  const worst = (areas: number[], side: number): number => {
    let sum = 0
    for (const a of areas) sum += a
    const thick = sum / side
    let bad = 0
    for (const a of areas) {
      const len = a / thick
      const ratio = len > thick ? len / thick : thick / len
      if (ratio > bad) bad = ratio
    }
    return bad
  }

  const flush = (): void => {
    let sum = 0
    for (const r of row) sum += r.a
    if (rem.w >= rem.h) {
      const thick = sum / rem.h
      let y = rem.y
      for (const r of row) {
        const len = r.a / thick
        out.push({ item: r.it, rect: { x: rem.x, y, w: thick, h: len } })
        y += len
      }
      rem = { x: rem.x + thick, y: rem.y, w: rem.w - thick, h: rem.h }
    } else {
      const thick = sum / rem.w
      let x = rem.x
      for (const r of row) {
        const len = r.a / thick
        out.push({ item: r.it, rect: { x, y: rem.y, w: len, h: thick } })
        x += len
      }
      rem = { x: rem.x, y: rem.y + thick, w: rem.w, h: rem.h - thick }
    }
    row = []
  }

  for (const entry of entries) {
    if (row.length > 0) {
      const side = Math.min(rem.w, rem.h)
      const without = worst(
        row.map((r) => r.a),
        side,
      )
      if (worst([...row.map((r) => r.a), entry.a], side) > without) flush()
    }
    row.push(entry)
  }
  flush()
  return out
}
