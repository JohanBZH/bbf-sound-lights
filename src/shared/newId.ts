let counter = 0

/**
 * Short id for a playlist entry. It only has to be unique within one playlist file: the
 * timestamp separates app runs, the counter separates calls in the same millisecond, and the
 * random tail covers two windows or machines producing ids at the same instant.
 */
export function newId(): string {
  counter = (counter + 1) % 1_679_616 // 36^4, so the counter always fits in 4 characters
  const random = Math.random().toString(36).slice(2, 8)
  return `${Date.now().toString(36)}${counter.toString(36).padStart(4, '0')}${random}`
}
