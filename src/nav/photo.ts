/** Longest side of a photo in an expedition, in pixels. */
const SIDE = 1280

/**
 * A picture file as a small JPEG. Drawing it again leaves out everything else that was in the file, such as where and
 * when it was taken. Throws when it is no picture.
 */
export async function shrink(file: Blob, most: number): Promise<string> {
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    for (let scale = Math.min(1, SIDE / Math.max(image.width, image.height)); ; scale *= 0.8) {
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const draw = canvas.getContext('2d')!
      // A JPEG has no see-through parts.
      draw.fillStyle = '#fff'
      draw.fillRect(0, 0, canvas.width, canvas.height)
      draw.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.85, 0.7]) {
        const data = canvas.toDataURL('image/jpeg', quality)
        if (data.length <= most) return data
      }
    }
  } finally { image.close() }
}
