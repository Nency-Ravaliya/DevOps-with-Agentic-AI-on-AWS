import { NextResponse } from 'next/server'
import redis, { KEYS } from '@/lib/redis'
import { v4 as uuidv4 } from 'uuid'

export async function POST(req: Request) {
  try {
    const { name } = await req.json()
    if (!name || typeof name !== 'string' || name.length > 30) {
      return NextResponse.json({ error: 'Invalid name' }, { status: 400 })
    }
    const id = uuidv4()
    const participant = { id, name: name.trim(), joinedAt: Date.now() }
    await redis.hset(KEYS.participants, id, JSON.stringify(participant))
    await redis.incr(KEYS.totalJoined)
    // Publish count update for SSE
    const total = await redis.get(KEYS.totalJoined)
    await redis.publish('count_update', JSON.stringify({ total: parseInt(total || '0') }))
    return NextResponse.json({ id, name: name.trim() })
  } catch (err) {
    console.error('Join error:', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
