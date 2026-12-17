'use client'
// Admin page — open on the presenter's laptop, not shown to audience
import { useState, useEffect } from 'react'

export default function AdminPage() {
  const [stats, setStats] = useState<Record<string, unknown>>({})

  useEffect(() => {
    const fetchStats = () =>
      fetch('/api/vote').then(r => r.json()).then(setStats).catch(() => {})
    fetchStats()
    const interval = setInterval(fetchStats, 3000)
    return () => clearInterval(interval)
  }, [])

  async function endSession() {
    await fetch('/api/admin/end-session', { method: 'POST' })
    alert('Session ended — audience will be redirected to vote screen')
  }

  return (
    <main className="min-h-screen p-8">
      <h1 className="text-3xl font-black mb-6">🎛️ Admin Panel</h1>
      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="card">
          <p className="text-white/50 text-sm">Total Joined</p>
          <p className="text-4xl font-black text-brand-500">{(stats as any).totalJoined || 0}</p>
        </div>
        <div className="card">
          <p className="text-white/50 text-sm">Votes Cast</p>
          <p className="text-4xl font-black text-brand-500">
            {Object.values((stats as any).takeaways || {}).reduce((a: number, b: unknown) => a + (b as number), 0)}
          </p>
        </div>
      </div>

      <div className="card mb-6">
        <h2 className="font-bold mb-3">Ratings</h2>
        {[5,4,3,2,1].map(r => (
          <div key={r} className="flex items-center gap-3 mb-2">
            <span>{'⭐'.repeat(r)}</span>
            <div className="flex-1 bg-white/10 rounded-full h-3">
              <div
                className="bg-brand-500 h-3 rounded-full transition-all"
                style={{ width: `${Math.min(100, ((stats as any).ratings?.[r] || 0) * 10)}%` }}
              />
            </div>
            <span className="text-white/60 text-sm w-6">{(stats as any).ratings?.[r] || 0}</span>
          </div>
        ))}
      </div>

      <button
        onClick={endSession}
        className="w-full bg-red-500 hover:bg-red-600 text-white font-bold py-4 px-8 rounded-2xl text-xl transition-all"
      >
        🔚 End Session (redirect audience to vote)
      </button>
    </main>
  )
}
