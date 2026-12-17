'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function JoinPage() {
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to join')
      localStorage.setItem('participant_id', data.id)
      localStorage.setItem('participant_name', name.trim())
      router.push('/react')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-10">
      {/* Logo / header */}
      <div className="text-center mb-10 animate-float">
        <div className="text-6xl mb-4">🚀</div>
        <h1 className="text-3xl font-black text-white tracking-tight">DevOps Live</h1>
        <p className="text-white/60 mt-1 text-sm">Student Community Day · Rajkot 2026</p>
      </div>

      {/* Join card */}
      <div className="card w-full max-w-sm">
        <h2 className="text-xl font-bold text-center mb-6">Join the session!</h2>
        <form onSubmit={handleJoin} className="flex flex-col gap-4">
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-3
                       text-white placeholder-white/40 text-lg outline-none
                       focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30
                       transition-all"
            autoFocus
          />
          {error && <p className="text-red-400 text-sm text-center">{error}</p>}
          <button
            type="submit"
            disabled={loading || !name.trim()}
            className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
          >
            {loading ? '⏳ Joining...' : "Let's go! →"}
          </button>
        </form>
      </div>

      {/* Live count */}
      <LiveCount />

      {/* Footer */}
      <p className="mt-10 text-white/30 text-xs text-center">
        by @nensi1107 · youtube.com/@nensi1107
      </p>
    </main>
  )
}

function LiveCount() {
  const [count, setCount] = useState<number | null>(null)

  if (typeof window !== 'undefined') {
    // SSE subscription for live count
    if (!window.__countSSE) {
      window.__countSSE = true
      const es = new EventSource('/api/stream?type=count')
      es.onmessage = (e) => {
        try { setCount(JSON.parse(e.data).total) } catch {}
      }
    }
  }

  if (count === null) return null
  return (
    <p className="mt-6 text-white/50 text-sm animate-pulse">
      🟢 {count} {count === 1 ? 'person' : 'people'} joined
    </p>
  )
}

declare global {
  interface Window { __countSSE?: boolean }
}
