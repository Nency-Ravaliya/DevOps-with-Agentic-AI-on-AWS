'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

const TAKEAWAYS = [
  { key: 'cicd',       label: '⚙️  CI/CD pipelines & GitHub Actions' },
  { key: 'kubernetes', label: '☸️  Kubernetes & Amazon EKS' },
  { key: 'bedrock',    label: '🤖  AI agent with Amazon Bedrock' },
  { key: 'everything', label: '🔥  Honestly, all of it' },
]

export default function VotePage() {
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [takeaway, setTakeaway] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function handleSubmit() {
    if (!rating || !takeaway) return
    setLoading(true)
    await fetch('/api/vote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, takeaway }),
    }).catch(() => {})
    setSubmitted(true)
    setLoading(false)
    setTimeout(() => router.push('/connect'), 1200)
  }

  if (submitted) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-6">
        <div className="text-6xl mb-4 animate-bounce">🎉</div>
        <h2 className="text-2xl font-black text-center">Thank you!</h2>
        <p className="text-white/50 mt-2">Taking you to the next step...</p>
      </main>
    )
  }

  return (
    <main className="min-h-screen flex flex-col px-6 py-10 max-w-sm mx-auto">
      <div className="text-center mb-8">
        <div className="text-4xl mb-3">📝</div>
        <h1 className="text-2xl font-black">Quick 2 questions!</h1>
        <p className="text-white/50 text-sm mt-1">30 seconds, I promise</p>
      </div>

      {/* Star rating */}
      <div className="card mb-5">
        <p className="font-semibold mb-4 text-center">Did you learn something today?</p>
        <div className="flex justify-center gap-3">
          {[1, 2, 3, 4, 5].map(star => (
            <button
              key={star}
              onMouseEnter={() => setHovered(star)}
              onMouseLeave={() => setHovered(0)}
              onClick={() => setRating(star)}
              className="text-4xl transition-all duration-100 hover:scale-125"
            >
              {star <= (hovered || rating) ? '⭐' : '☆'}
            </button>
          ))}
        </div>
        {rating > 0 && (
          <p className="text-center text-white/60 text-sm mt-3">
            {['', 'Not really 😅', 'A little bit', 'Yes, definitely!', 'Learned a ton!', 'My mind is blown 🤯'][rating]}
          </p>
        )}
      </div>

      {/* Takeaway */}
      <div className="card mb-6">
        <p className="font-semibold mb-4 text-center">Your biggest takeaway?</p>
        <div className="flex flex-col gap-2">
          {TAKEAWAYS.map(t => (
            <button
              key={t.key}
              onClick={() => setTakeaway(t.key)}
              className={`text-left p-3 rounded-xl border transition-all text-sm font-medium
                ${takeaway === t.key
                  ? 'bg-brand-500 border-brand-500 text-white'
                  : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={handleSubmit}
        disabled={!rating || !takeaway || loading}
        className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100"
      >
        {loading ? '⏳ Sending...' : 'Submit & continue →'}
      </button>
    </main>
  )
}
