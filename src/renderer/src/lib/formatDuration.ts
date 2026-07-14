export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined) {
    return '--:--'
  }
  const minutes = Math.floor(seconds / 60)
  const remaining = Math.floor(seconds % 60)
  return `${minutes}:${remaining.toString().padStart(2, '0')}`
}
