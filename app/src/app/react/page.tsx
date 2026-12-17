'use client'
import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'

const REACTIONS = [
  { emoji: '🚀', label: 'Mind blown', key: 'mindblown' },
  { emoji: '😮', label: 'Wait what?', key: 'waitwhat' },
  { emoji: '🤔', label: 'Still here', key: 'thinking' },
  { emoji: '💥', label: 'Break it!!', key: 'breakit' },
]

type Counts = Record<string, number>

export default function ReactPage() {
  const [counts, setCounts] = useState<Counts>({})
  const [floaters, setFloaters] = useState<{ id: number; emoji: string; x: number }[]>([])
  const [sessionDone, setSessionDone] = useState(false)
  const router = useRouter()

  // SSE for live reaction counts
  useEffect(() => {
    const es = new EventSource('/api/stream?type=reactions')
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'reactions') setCounts(data.counts)
        if (data.type === 'session_end') setSessionDone(true)
      } catch {}
    }
    return () => es.close()
  }, [])

  const sendReaction = useCallback(async (key: string, emoji: string) => {
    // Optimistic update + floating emoji
    setCounts(prev => ({ ...prev, [key]: (prev[key] || 0) + 1 }))
    const id = Date.now()
    const x = 10 + Math.random() * 60
    setFloaters(prev => [...prev, { id, emoji, x }])
    setTimeout(() => setFloaters(prev => prev.filter(f => f.id !== id)), 1600)

    await fetch('/api/react', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    }).catch(() => {})
  }, [])

  if (sessionDone) {
    router.push('/vote')
    return null
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-between px-4 py-8">
      {/* Floating emojis */}
      {floaters.map(f => (
        <span
          key={f.id}
          className="float-emoji"
          style={{ left: `${f.x}%`, bottom: '20%' }}
        >{f.emoji}</span>
      ))}

      {/* Header */}
      <div className="text-center">
        <h1 className="text-2xl font-black">How&apos;s it going? 👀</h1>
        <p className="text-white/50 text-sm mt-1">Tap as many times as you want</p>
      </div>

      {/* Reaction buttons */}
      <div className="grid grid-cols-2 gap-4 w-full max-w-sm my-auto">
        {REACTIONS.map(r => (
          <button
            key={r.key}
            onClick={() => sendReaction(r.key, r.emoji)}
            className="emoji-btn"
          >
            <span className="text-5xl">{r.emoji}</span>
            <span className="text-sm font-semibold">{r.label}</span>
            <span className="text-2xl font-black text-brand-500">
              {counts[r.key] || 0}
            </span>
          </button>
        ))}
      </div>

      {/* Total */}
      <div className="card text-center w-full max-w-sm">
        <p className="text-white/50 text-xs mb-1">Total reactions</p>
        <p className="text-4xl font-black text-brand-500">
          {Object.values(counts).reduce((a, b) => a + b, 0)}
        </p>
        <p className="text-white/40 text-xs mt-2">by @nensi1107</p>
      </div>
    </main>
  )
}
