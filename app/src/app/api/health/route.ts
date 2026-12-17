import { NextResponse } from 'next/server'
import redis from '@/lib/redis'

export async function GET() {
  try {
    await redis.ping()
    return NextResponse.json({ status: 'ok', redis: 'connected', ts: Date.now() })
  } catch {
    return NextResponse.json({ status: 'degraded', redis: 'disconnected' }, { status: 200 })
  }
}
