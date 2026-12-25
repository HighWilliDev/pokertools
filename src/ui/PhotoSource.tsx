// Источник снимка: своя камера с углом (главная кнопка) и галерея (значок рядом).
import { useRef, useState } from 'preact/hooks'
import { photoFromFile } from '../vision/photo'
import type { Shot } from '../vision/v4'
import { askMotionPermission, Camera } from './Camera'

export function usePhotoSource(onPhoto: (canvas: HTMLCanvasElement, shot: Shot | null) => void, onError: (text: string) => void) {
  const [camera, setCamera] = useState(false)
  const gallery = useRef<HTMLInputElement>(null)
  const system = useRef<HTMLInputElement>(null)

  const load = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      onPhoto(await photoFromFile(file), null)
    } catch {
      onError('Не удалось открыть фото')
    }
  }

  const buttons = (enabled: boolean) => (
    <div class="photo-buttons">
      <button
        class="btn"
        disabled={!enabled}
        onClick={async () => {
          await askMotionPermission()
          setCamera(true)
        }}
      >
        Сфотографировать
      </button>
      <button class="icon-btn outlined" disabled={!enabled} aria-label="Из галереи" onClick={() => gallery.current?.click()}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M22,16V4c0,-1.1 -0.9,-2 -2,-2H8c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h12c1.1,0 2,-0.9 2,-2zM11,12l2.03,2.71L16,11l4,5H8l3,-4zM2,6v14c0,1.1 0.9,2 2,2h14v-2H4V6H2z" />
        </svg>
      </button>
      <input ref={gallery} type="file" accept="image/*" hidden onChange={load} />
      <input ref={system} type="file" accept="image/*" capture="environment" hidden onChange={load} />
    </div>
  )

  const overlay = camera ? (
    <Camera
      onClose={() => setCamera(false)}
      onShot={(c, shot) => {
        setCamera(false)
        onPhoto(c, shot)
      }}
      onFallback={() => {
        setCamera(false)
        system.current?.click()
      }}
    />
  ) : null

  return { buttons, overlay }
}
