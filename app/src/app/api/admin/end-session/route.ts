import { NextResponse } from 'next/server'
import redis from '@/lib/redis'

export async function POST() {
  await redis.publish('session_control', JSON.stringify({ action: 'end_session' }))
  return NextResponse.json({ ok: true })
}
