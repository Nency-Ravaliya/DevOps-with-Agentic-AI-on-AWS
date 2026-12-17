import { NextRequest } from 'next/server'
import Redis from 'ioredis'
import { KEYS } from '@/lib/redis'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const type = req.nextUrl.searchParams.get('type') || 'reactions'

  const encoder = new TextEncoder()
  const channel = type === 'count' ? 'count_update' : 'reactions_update'

  // Each SSE connection gets its own subscriber Redis connection
  const sub = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')
  const reader = new Redis(process.env.REDIS_URL || 'redis://localhost:6379')

  const stream = new ReadableStream({
    async start(controller) {
      // Send current state immediately
      try {
        if (type === 'count') {
          const total = await reader.get(KEYS.totalJoined)
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ total: parseInt(total || '0') })}\n\n`))
        } else {
          const VALID_KEYS = ['mindblown', 'waitwhat', 'thinking', 'breakit']
          const counts: Record<string, number> = {}
          for (const k of VALID_KEYS) {
            const val = await reader.get(KEYS.reactions(k))
            counts[k] = parseInt(val || '0')
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'reactions', counts })}\n\n`))
        }
      } catch {}

      await sub.subscribe(channel, 'session_control')

      sub.on('message', (ch, msg) => {
        try {
          if (ch === 'session_control') {
            const data = JSON.parse(msg)
            if (data.action === 'end_session') {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'session_end' })}\n\n`))
            }
          } else {
            controller.enqueue(encoder.encode(`data: ${msg}\n\n`))
          }
        } catch {}
      })

      // Keepalive ping every 20s
      const ping = setInterval(() => {
        try { controller.enqueue(encoder.encode(': ping\n\n')) } catch { clearInterval(ping) }
      }, 20000)

      req.signal.addEventListener('abort', () => {
        clearInterval(ping)
        sub.disconnect()
        reader.disconnect()
        controller.close()
      })
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
