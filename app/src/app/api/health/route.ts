import { NextResponse } from 'next/server'
import redis from '@/lib/redis'

export const dynamic = 'force-dynamic'

export async function GET() {
  // Check connection status without sending a command (avoids maxRetries issue)
  const status = redis.status  // 'ready' | 'connecting' | 'reconnecting' | etc.
  if (status === 'ready') {
    return NextResponse.json({ status: 'ok', redis: 'connected', ts: Date.now() })
  }
  // If not ready yet, attempt a ping with its own timeout
  try {
    const result = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('ping timeout')), 2000)
      ),
    ])
    return NextResponse.json({ status: 'ok', redis: 'connected', result, ts: Date.now() })
  } catch {
    return NextResponse.json({ status: 'degraded', redis: status, ts: Date.now() }, { status: 200 })
  }
}
