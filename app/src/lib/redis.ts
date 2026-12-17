import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL || 'redis://redis:6379', {
  retryStrategy: (times) => Math.min(times * 100, 3000),
  enableOfflineQueue: true,
})

redis.on('error', (err) => {
  if (process.env.NODE_ENV !== 'production') console.error('Redis error:', err.message)
})

export default redis

// Key helpers
export const KEYS = {
  participants: 'session:participants',
  reactions:   (emoji: string) => `reactions:${emoji}`,
  votes:       (q: string) => `votes:${q}`,
  names:       'session:names',
  totalJoined: 'session:total_joined',
}
