// Счёт стопок в фоне — интерфейс не подвисает (на Android это Dispatchers.Default).
import { count } from './angleCounter'

export interface CountRequest {
  id: number
  pixels: Int32Array
  width: number
  height: number
  angle: number
}

self.onmessage = (e: MessageEvent<CountRequest>) => {
  const q = e.data
  try {
    const stacks = count(q.pixels, q.width, q.height, q.angle, NaN)
    ;(self as unknown as Worker).postMessage({ id: q.id, stacks })
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id: q.id, error: String(err) })
  }
}
