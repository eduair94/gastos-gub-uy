interface Bucket { count: number, resetTime: number }

/** Un tope por clave y por ventana, en la memoria del proceso. Con dos workers, el tope real es el doble. */
export class Limiter {
  private hits = new Map<string, Bucket>()
  constructor(private max: number, private windowMs: number) {
    const timer = setInterval(() => this.cleanup(), 10 * 60_000)
    timer.unref?.()
  }

  allow(id: string): boolean {
    const now = Date.now()
    const b = this.hits.get(id)
    if (!b || now > b.resetTime) {
      this.hits.set(id, { count: 1, resetTime: now + this.windowMs })
      return true
    }
    if (b.count >= this.max) return false
    b.count++
    return true
  }

  private cleanup(): void {
    const now = Date.now()
    for (const [id, b] of this.hits) {
      if (now > b.resetTime) this.hits.delete(id)
    }
  }
}
