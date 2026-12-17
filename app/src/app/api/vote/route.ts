import { NextResponse } from 'next/server'
import redis, { KEYS } from '@/lib/redis'

const VALID_TAKEAWAYS = ['cicd', 'kubernetes', 'bedrock', 'everything']

export async function POST(req: Request) {
  try {
    const { rating, takeaway } = await req.json()
    if (!rating || rating < 1 || rating > 5) {
      return NextResponse.json({ error: 'Invalid rating' }, { status: 400 })
    }
    if (!VALID_TAKEAWAYS.includes(takeaway)) {
      return NextResponse.json({ error: 'Invalid takeaway' }, { status: 400 })
    }
    await redis.incr(KEYS.votes(`rating_${rating}`))
    await redis.incr(KEYS.votes(`takeaway_${takeaway}`))
    await redis.publish('vote_update', JSON.stringify({ rating, takeaway }))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function GET() {
  try {
    const ratings: Record<string, number> = {}
    for (let i = 1; i <= 5; i++) {
      const v = await redis.get(KEYS.votes(`rating_${i}`))
      ratings[i] = parseInt(v || '0')
    }
    const takeaways: Record<string, number> = {}
    for (const t of VALID_TAKEAWAYS) {
      const v = await redis.get(KEYS.votes(`takeaway_${t}`))
      takeaways[t] = parseInt(v || '0')
    }
    const total = await redis.get(KEYS.totalJoined)
    return NextResponse.json({ ratings, takeaways, totalJoined: parseInt(total || '0') })
  } catch (err) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
