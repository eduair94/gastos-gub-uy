import { defineEventHandler, sendRedirect } from 'h3'
import { pastedPathRedirect } from '../utils/pasted-path'

/** Va antes que `ssrConcurrency`: una redirección no ocupa un lugar de render. Ver ../utils/pasted-path.ts. */
export default defineEventHandler((event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const target = pastedPathRedirect(event.node.req.url || event.path)
  if (target) return sendRedirect(event, target, 301)
})
