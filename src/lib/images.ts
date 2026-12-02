import { useEffect, useState } from 'react'
import { getImage, SYNCED_EVENT } from '../storage/db'

/** Longest side of a stored picture. Big enough to read a screenshot, small enough to sync quickly. */
const MAX_SIDE = 2000
/** GIFs stay as they are (they may move), up to this size. */
const GIF_LIMIT = 3_000_000

export interface PreparedImage {
  name: string
  type: string
  width: number
  height: number
  data: Uint8Array
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

async function sizeOf(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}

/**
 * Makes a picture ready to store: scaled down to MAX_SIDE and saved as WebP (or JPEG where the
 * browser cannot write WebP). Text in screenshots stays sharp at this quality.
 */
export async function prepareImage(file: Blob, name = 'Bild'): Promise<PreparedImage> {
  if (file.type === 'image/gif' && file.size <= GIF_LIMIT) {
    const size = await sizeOf(file)
    return { name, type: 'image/gif', ...size, data: new Uint8Array(await file.arrayBuffer()) }
  }
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  let blob = await canvasBlob(canvas, 'image/webp', 0.88)
  if (!blob || blob.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/jpeg', 0.88)
  if (!blob) throw new Error('Das Bild konnte nicht gelesen werden.')
  // A small original (e.g. a tiny PNG) may beat the conversion.
  if (scale === 1 && file.size < blob.size && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) blob = file
  return { name, type: blob.type, width, height, data: new Uint8Array(await blob.arrayBuffer()) }
}

/** Picture files among dropped or pasted items. */
export function imageFiles(items: DataTransfer | null): File[] {
  if (!items) return []
  const files = [...items.files].filter((f) => f.type.startsWith('image/'))
  if (files.length > 0) return files
  return [...items.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f)
}

const urls = new Map<string, string>()

/** An address for a stored picture, or null while it is not on this device (yet). */
export function useImageUrl(id: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => (id ? urls.get(id) ?? null : null))
  useEffect(() => {
    if (!id) {
      setUrl(null)
      return
    }
    let alive = true
    const load = async () => {
      const known = urls.get(id)
      if (known) return setUrl(known)
      const image = await getImage(id)
      if (!alive) return
      if (!image) return setUrl(null)
      const made = URL.createObjectURL(new Blob([image.data as Uint8Array<ArrayBuffer>], { type: image.type }))
      urls.set(id, made)
      setUrl(made)
    }
    void load()
    // A sync may bring the picture from another device.
    const onSynced = () => void load()
    window.addEventListener(SYNCED_EVENT, onSynced)
    return () => {
      alive = false
      window.removeEventListener(SYNCED_EVENT, onSynced)
    }
  }, [id])
  return url
}
