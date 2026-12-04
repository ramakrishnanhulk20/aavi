import { downscaleSize } from './meterModel'

export interface PhotoData {
  bytes: Uint8Array
  // An object URL for the thumbnail. Whoever holds the photo must revoke it when the photo is dropped.
  url: string
  width: number
  height: number
}

const LONG_SIDE = 1600
const QUALITY = 0.82

// Decodes the file in the browser, shrinks it to at most 1600 pixels on the long side and re-saves it as a
// JPEG. The re-save also drops the camera's location and other tags, and gives the report one format.
export async function downscale(file: File): Promise<PhotoData> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const { width, height } = downscaleSize(bitmap.width, bitmap.height, LONG_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('no canvas')
    // A picture with see-through parts would turn black as a JPEG, so it is laid on white first.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (blob === null) throw new Error('no jpeg')
    return { bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob), width, height }
  } finally {
    bitmap.close()
  }
}
