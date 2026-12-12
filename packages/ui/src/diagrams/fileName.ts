/** A filename from the title, or a plain one. Nothing a title contains may steer a path. */
export function fileNameFor(title: string | undefined, otherwise = 'diagram'): string {
  const cleaned = (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return cleaned.length > 0 ? cleaned : otherwise
}
