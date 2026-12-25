// Камера приложения: показывает угол телефона к столу и горизонт и записывает их в момент снимка.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Shot } from '../vision/v4'
import { RECOMMENDED } from '../vision/v4'
import { photoFromVideo } from '../vision/photo'

/**
 * Направление «вверх» в осях телефона по углам ориентации (W3C: Z-X'-Y'', бета вокруг X, гамма вокруг Y):
 * g = (−sin γ·cos β, sin β, cos γ·cos β). Камера смотрит вдоль −Z: угол к столу = asin(g_z) — как по
 * датчику гравитации на Android (0 — строго сбоку, 90 — строго сверху).
 */
export function tiltOf(beta: number, gamma: number): Shot {
  const b = (beta * Math.PI) / 180, c = (gamma * Math.PI) / 180
  const gx = -Math.sin(c) * Math.cos(b), gy = Math.sin(b), gz = Math.cos(c) * Math.cos(b)
  const angle = (Math.asin(Math.max(-1, Math.min(1, gz))) * 180) / Math.PI
  const a = (Math.atan2(gy, gx) * 180) / Math.PI
  const roll = ((((a + 45) % 90) + 90) % 90) - 45
  return { angle, roll }
}

/** Датчик ориентации: в Safari (iOS 13+) — только после разрешения, запрос — из нажатия кнопки. */
export async function askMotionPermission(): Promise<boolean> {
  const D = (window as any).DeviceOrientationEvent
  if (D && typeof D.requestPermission === 'function') {
    try {
      return (await D.requestPermission()) === 'granted'
    } catch {
      return false
    }
  }
  return true
}

export function Camera({ onShot, onClose, onFallback }: { onShot: (c: HTMLCanvasElement, shot: Shot | null) => void; onClose: () => void; onFallback: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [tilt, setTilt] = useState<Shot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [portrait, setPortrait] = useState(window.innerHeight > window.innerWidth)
  const smooth = useRef<Shot | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let stopped = false
    navigator.mediaDevices
      ?.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
      .then(s => {
        if (stopped) return s.getTracks().forEach(t => t.stop())
        stream = s
        if (video.current) {
          video.current.srcObject = s
          video.current.play().catch(() => {})
        }
      })
      .catch(() => setError('Камера недоступна. Разрешите доступ к камере для Safari в «Настройках» или снимите системной камерой.'))
    if (!navigator.mediaDevices) setError('Камера в этом браузере недоступна.')
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return
      const t = tiltOf(e.beta, e.gamma), s = smooth.current
      smooth.current = s ? { angle: s.angle + 0.15 * (t.angle - s.angle), roll: s.roll + 0.15 * (t.roll - s.roll) } : t
      setTilt(smooth.current)
    }
    const onResize = () => setPortrait(window.innerHeight > window.innerWidth)
    window.addEventListener('deviceorientation', onTilt)
    window.addEventListener('resize', onResize)
    return () => {
      stopped = true
      stream?.getTracks().forEach(t => t.stop())
      window.removeEventListener('deviceorientation', onTilt)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const shoot = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    onShot(photoFromVideo(v), smooth.current)
  }

  const [lo, hi] = RECOMMENDED
  const inRange = tilt != null && tilt.angle >= lo && tilt.angle <= hi
  const levelOk = tilt != null && Math.abs(tilt.roll) < 2
  return (
    <div class="camera">
      <video ref={video} playsInline muted autoPlay />
      <div class="camera-badge">
        {error ? (
          <div>{error}</div>
        ) : tilt == null ? (
          <div>Датчик положения недоступен</div>
        ) : (
          <>
            <div class="camera-angle" style={{ color: inRange ? '#66BB6A' : '#FFCA28' }}>Угол к столу {Math.round(tilt.angle)}°</div>
            <div>
              {tilt.angle < lo
                ? `Смотрите на стопки чуть больше сверху: нужно ${lo}–${hi}°`
                : tilt.angle > hi
                  ? `Опустите телефон ниже, ближе к столу: нужно ${lo}–${hi}°`
                  : 'Хороший угол'}
            </div>
            <div style={{ color: levelOk ? '#66BB6A' : '#FFCA28' }}>{levelOk ? 'Горизонт ровно' : `Горизонт завален на ${Math.abs(Math.round(tilt.roll))}°`}</div>
          </>
        )}
        {portrait && !error && <div class="camera-turn">Поверните телефон горизонтально</div>}
      </div>
      <button class="camera-close" onClick={onClose}>
        Закрыть
      </button>
      {error ? (
        <button class="camera-fallback" onClick={onFallback}>
          Системная камера
        </button>
      ) : (
        <button class="camera-shutter" aria-label="Снять" onClick={shoot} />
      )}
    </div>
  )
}
