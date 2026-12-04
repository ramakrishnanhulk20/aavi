'use client'

import { useId, useState, type ChangeEvent } from 'react'
import { PHOTO_COPY } from './meterCopy'
import { downscale, type PhotoData } from './photos'

export const MAX_PHOTOS = 3

export interface PhotoItem extends PhotoData {
  id: number
}

// The page owns the photos, so Start over and leaving the page can let go of every thumbnail address in one place.
export function PhotoPicker({
  photos,
  onAdd,
  onRemove,
}: {
  photos: readonly PhotoItem[]
  onAdd: (photo: PhotoData) => void
  onRemove: (id: number) => void
}) {
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const full = photos.length >= MAX_PHOTOS
  const unavailable = full || busy

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // The same file can then be chosen again after it was removed.
    event.target.value = ''
    if (file === undefined) return
    setBusy(true)
    setFailed(false)
    try {
      onAdd(await downscale(file))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ap-meter-photos">
      <input
        id={inputId}
        className="ap-sr ap-meter-file"
        type="file"
        accept="image/*"
        capture="environment"
        disabled={unavailable}
        onChange={pick}
      />
      <label
        htmlFor={inputId}
        className="ap-button ap-button--quiet ap-meter-file-label"
        aria-disabled={unavailable ? 'true' : undefined}
      >
        {PHOTO_COPY.add}
      </label>
      {failed ? (
        <p className="ap-fine ap-meter-photo-error" role="alert">
          {PHOTO_COPY.unreadable}
        </p>
      ) : null}
      {photos.length > 0 ? (
        <ul className="ap-meter-thumbs">
          {photos.map((photo, index) => (
            <li key={photo.id} className="ap-meter-thumb">
              <img src={photo.url} alt={`Photo ${index + 1}`} width={96} height={96} />
              <button type="button" className="ap-meter-text-button" onClick={() => onRemove(photo.id)}>
                {PHOTO_COPY.remove}
                <span className="ap-sr"> photo {index + 1}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
