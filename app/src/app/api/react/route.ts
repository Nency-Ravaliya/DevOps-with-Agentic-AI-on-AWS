import { NextResponse } from 'next/server'
import redis, { KEYS } from '@/lib/redis'

const VALID_KEYS = ['mindblown', 'waitwhat', 'thinking', 'breakit']

export async function POST(req: Request) {
  try {
    const { key } = await req.json()
    if (!VALID_KEYS.includes(key)) {
      return NextResponse.json({ error: 'Invalid reaction' }, { status: 400 })
    }
    await redis.incr(KEYS.reactions(key))
    // Publish for SSE subscribers
    const counts: Record<string, number> = {}
    for (const k of VALID_KEYS) {
      const val = await redis.get(KEYS.reactions(k))
      counts[k] = parseInt(val || '0')
    }
    await redis.publish('reactions_update', JSON.stringify({ type: 'reactions', counts }))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
