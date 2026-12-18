/**
 * Draws an SVG as a PNG through a canvas.
 *
 * At twice the drawn size, because a PNG is fixed and somebody will put it in a slide and enlarge it. From a `data:`
 * URI, which does not taint the canvas - a remote image would, and `toBlob` would then throw.
 */
export async function svgToPng(svg: string, width: number, height: number, wanted = 2): Promise<Blob> {
  // A very long diagram would pass what a canvas can hold, and come out blank.
  const scale = Math.min(wanted, 16_000 / Math.max(width, height))
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('the picture could not be loaded for drawing'))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('no 2d canvas in this host')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob === null ? reject(new Error('the canvas produced nothing')) : resolve(blob)), 'image/png')
  })
}
