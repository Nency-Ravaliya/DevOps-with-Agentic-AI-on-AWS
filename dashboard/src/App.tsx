import { useState, useEffect, useRef, useCallback } from 'react'
import clsx from 'clsx'

// Config — update AGENT_URL to your EKS agent service URL after deploy
const AGENT_URL  = import.meta.env.VITE_AGENT_URL  || 'http://localhost:8000'
const APP_URL    = import.meta.env.VITE_APP_URL    || 'http://localhost:3000'
const GH_REPO    = import.meta.env.VITE_GH_REPO   || 'Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS'

type PodStatus = { name: string; phase: string; container_statuses: { restart_count: number; state: Record<string, unknown>; ready: boolean }[] }
type AgentEvent = { event: string; text?: string; tool?: string; input?: unknown; result?: unknown; message?: string; needs_approval?: boolean }
type ApprovalData = { deployment_name: string; patch: Record<string, unknown> }

function usePodStatus(deploymentName: string) {
  const [pods, setPods] = useState<PodStatus[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetch_ = () =>
      fetch(`${AGENT_URL}/pod-status/${deploymentName}`)
        .then(r => r.json())
        .then(d => { setPods(d.pods || []); setLoading(false) })
        .catch(() => setLoading(false))
    fetch_()
    const t = setInterval(fetch_, 5000)
    return () => clearInterval(t)
  }, [deploymentName])

  return { pods, loading }
}

function useAudienceStats() {
  const [stats, setStats] = useState({ totalJoined: 0, ratings: {}, takeaways: {} })
  useEffect(() => {
    const fetch_ = () =>
      fetch(`${APP_URL}/api/vote`).then(r => r.json()).then(setStats).catch(() => {})
    fetch_()
    const t = setInterval(fetch_, 4000)
    return () => clearInterval(t)
  }, [])
  return stats
}

export default function App() {
  const [agentLog, setAgentLog]           = useState<AgentEvent[]>([])
  const [agentRunning, setAgentRunning]   = useState(false)
  const [pendingApproval, setPendingApproval] = useState<ApprovalData | null>(null)
  const [phase, setPhase]                 = useState<'idle' | 'investigating' | 'awaiting_approval' | 'fixing' | 'done'>('idle')
  const logEndRef = useRef<HTMLDivElement>(null)
  const { pods, loading: podsLoading }    = usePodStatus('demo-app')
  const audienceStats                     = useAudienceStats()

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [agentLog])

  const startInvestigation = useCallback(async () => {
    setAgentLog([])
    setAgentRunning(true)
    setPendingApproval(null)
    setPhase('investigating')

    const res = await fetch(`${AGENT_URL}/investigate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deployment_name: 'demo-app' }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event: AgentEvent = JSON.parse(line.slice(6))
          if (event.event === 'done') break
          setAgentLog(prev => [...prev, event])
          // Extract fix patch if agent suggests one
          if (event.event === 'complete' && event.needs_approval) {
            setPhase('awaiting_approval')
            // Parse the fix from last thinking block — look for "patch" JSON
            setPendingApproval({
              deployment_name: 'demo-app',
              patch: {
                spec: {
                  template: {
                    spec: {
                      containers: [{
                        name: 'demo-app',
                        env: [
                          { name: 'APP_SECRET_KEY', valueFrom: { secretKeyRef: { name: 'demo-app-secrets', key: 'APP_SECRET_KEY' } } }
                        ]
                      }]
                    }
                  }
                }
              }
            })
          }
        } catch {}
      }
    }
    setAgentRunning(false)
    if (phase !== 'awaiting_approval') setPhase('done')
  }, [phase])

  const approveFix = useCallback(async () => {
    if (!pendingApproval) return
    setPhase('fixing')
    setAgentLog(prev => [...prev, { event: 'approved', message: '✅ Human approved the fix. Applying patch...' }])

    const res = await fetch(`${AGENT_URL}/approve-fix`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pendingApproval),
    })
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event: AgentEvent = JSON.parse(line.slice(6))
          if (event.event !== 'done') setAgentLog(prev => [...prev, event])
        } catch {}
      }
    }
    setPhase('done')
    setPendingApproval(null)
  }, [pendingApproval])

  // Determine overall health
  const crashedPods = pods.filter(p =>
    p.container_statuses?.some(cs => (cs.state as Record<string, unknown>).waiting && (cs.state as Record<string, unknown>).waiting !== null)
  )
  const allHealthy = pods.length > 0 && crashedPods.length === 0 && pods.every(p => p.phase === 'Running')

  return (
    <div className="min-h-screen p-4 grid grid-cols-12 gap-4">
      {/* ── TOP BAR ─────────────────────────────────────── */}
      <div className="col-span-12 card-dark flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-2xl">🚀</span>
          <div>
            <h1 className="font-bold text-lg leading-none">DevOps Live</h1>
            <p className="text-gray-500 text-xs">Student Community Day · Rajkot 2026 · @nensi1107</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <StatChip label="Audience" value={audienceStats.totalJoined} color="blue" />
          <StatChip label="Pods" value={pods.length} color={allHealthy ? 'green' : 'red'} />
          <a href={`https://github.com/${GH_REPO}/actions`} target="_blank"
             className="text-xs text-gray-500 hover:text-white transition-colors">
            GitHub Actions ↗
          </a>
        </div>
      </div>

      {/* ── LEFT: POD HEALTH ────────────────────────────── */}
      <div className="col-span-4 flex flex-col gap-4">
        <div className="card-dark">
          <h2 className="text-sm font-bold text-gray-400 mb-3 uppercase tracking-wider">Kubernetes Pods</h2>
          {podsLoading ? (
            <p className="text-gray-600 text-sm">Connecting to cluster...</p>
          ) : pods.length === 0 ? (
            <p className="text-gray-600 text-sm">No pods found in devops-demo namespace</p>
          ) : (
            <div className="flex flex-col gap-2">
              {pods.map(pod => <PodCard key={pod.name} pod={pod} />)}
            </div>
          )}
        </div>

        {/* Audience Stats */}
        <div className="card-dark">
          <h2 className="text-sm font-bold text-gray-400 mb-3 uppercase tracking-wider">Audience</h2>
          <div className="grid grid-cols-2 gap-3">
            <BigStat label="Joined" value={audienceStats.totalJoined} />
            <BigStat label="Voted" value={Object.values(audienceStats.takeaways as Record<string,number>).reduce((a,b)=>a+b,0)} />
          </div>
          <TakeawayBars takeaways={audienceStats.takeaways as Record<string,number>} />
        </div>

        {/* Controls */}
        <div className="card-dark flex flex-col gap-3">
          <h2 className="text-sm font-bold text-gray-400 uppercase tracking-wider">Controls</h2>
          <button
            onClick={() => {
              if (confirm('Apply broken deployment? This will cause CrashLoopBackOff.')) {
                // Trigger via kubectl (run in terminal) — just show instruction
                setAgentLog(prev => [...prev, { event: 'info', message: '⚡ Run: kubectl apply -f k8s/broken-app.yaml\n   Then watch the pods crash...' }])
              }
            }}
            className="bg-red-900/50 hover:bg-red-900 border border-red-700 text-red-300 font-bold py-3 px-4 rounded-xl transition-all text-sm"
          >
            💥 Break the App
          </button>
          <button
            onClick={startInvestigation}
            disabled={agentRunning}
            className={clsx(
              'font-bold py-3 px-4 rounded-xl transition-all text-sm',
              agentRunning
                ? 'bg-gray-800 text-gray-600 cursor-not-allowed'
                : 'bg-indigo-900/50 hover:bg-indigo-900 border border-indigo-700 text-indigo-300'
            )}
          >
            {agentRunning ? '🤖 Investigating...' : '🔍 Investigate with AI'}
          </button>
          {pendingApproval && phase === 'awaiting_approval' && (
            <button
              onClick={approveFix}
              className="bg-green-900/50 hover:bg-green-900 border border-green-700 text-green-300 font-bold py-3 px-4 rounded-xl transition-all text-sm animate-pulse"
            >
              ✅ Approve & Apply Fix
            </button>
          )}
        </div>
      </div>

      {/* ── RIGHT: AI AGENT PANEL ───────────────────────── */}
      <div className="col-span-8 card-dark flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-gray-400 uppercase tracking-wider">
            🤖 AI Agent — Amazon Bedrock (Claude)
          </h2>
          <span className={clsx(
            'text-xs px-2 py-1 rounded-full border',
            phase === 'idle'               && 'status-gray',
            phase === 'investigating'      && 'status-yellow',
            phase === 'awaiting_approval'  && 'status-yellow',
            phase === 'fixing'             && 'status-yellow',
            phase === 'done'               && 'status-green',
          )}>
            {phase === 'idle'              && 'Waiting'}
            {phase === 'investigating'     && 'Investigating...'}
            {phase === 'awaiting_approval' && '⏸ Needs approval'}
            {phase === 'fixing'            && 'Applying fix...'}
            {phase === 'done'              && 'Done ✓'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto terminal-text text-sm space-y-1 min-h-[500px]">
          {agentLog.length === 0 && (
            <p className="text-gray-700 text-sm">
              Press "Investigate with AI" after the app crashes to start the agent...
            </p>
          )}
          {agentLog.map((event, i) => <AgentEventLine key={i} event={event} />)}
          {agentRunning && (
            <p className="text-indigo-400 cursor-blink terminal-text text-sm">
              Thinking
            </p>
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  )
}

function PodCard({ pod }: { pod: PodStatus }) {
  const cs = pod.container_statuses?.[0]
  const isRunning = pod.phase === 'Running' && cs?.ready
  const isCrashing = cs?.state && (cs.state as Record<string,unknown>).waiting
  const restarts = cs?.restart_count || 0

  return (
    <div className={clsx(
      'flex items-center justify-between p-3 rounded-lg border text-xs',
      isRunning  ? 'status-green' : isCrashing ? 'status-red' : 'status-yellow'
    )}>
      <div>
        <p className="font-mono font-bold">{pod.name.slice(0, 36)}</p>
        <p className="opacity-70 mt-0.5">{pod.phase} · restarts: {restarts}</p>
      </div>
      <div className="text-right">
        {isRunning  && <span>✓ Ready</span>}
        {isCrashing && <span>💥 {(cs?.state as Record<string,{reason?: string}>)?.waiting?.reason || 'Error'}</span>}
      </div>
    </div>
  )
}

function AgentEventLine({ event }: { event: AgentEvent }) {
  const color: Record<string, string> = {
    start:       'text-gray-400',
    thinking:    'text-white',
    tool_call:   'text-yellow-400',
    tool_result: 'text-cyan-400',
    complete:    'text-green-400',
    approved:    'text-green-300',
    error:       'text-red-400',
    info:        'text-blue-400',
  }

  const prefix: Record<string, string> = {
    start:       '→ ',
    thinking:    '  ',
    tool_call:   '⚙ ',
    tool_result: '  ↳ ',
    complete:    '✓ ',
    approved:    '✓ ',
    error:       '✗ ',
    info:        'ℹ ',
  }

  const text = event.text || event.message || ''
  return (
    <div className={clsx('slide-in leading-relaxed whitespace-pre-wrap', color[event.event] || 'text-gray-300')}>
      {prefix[event.event] || ''}{text}
    </div>
  )
}

function StatChip({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="text-center">
      <p className={clsx('text-2xl font-black', color === 'green' ? 'text-green-400' : color === 'red' ? 'text-red-400' : 'text-blue-400')}>{value}</p>
      <p className="text-gray-600 text-xs">{label}</p>
    </div>
  )
}

function BigStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-gray-800 rounded-lg p-3 text-center">
      <p className="text-3xl font-black text-indigo-400">{value}</p>
      <p className="text-gray-500 text-xs mt-1">{label}</p>
    </div>
  )
}

function TakeawayBars({ takeaways }: { takeaways: Record<string, number> }) {
  const labels: Record<string, string> = {
    cicd: '⚙️ CI/CD',
    kubernetes: '☸️ K8s',
    bedrock: '🤖 Bedrock',
    everything: '🔥 All',
  }
  const max = Math.max(...Object.values(takeaways), 1)
  return (
    <div className="mt-3 space-y-2">
      {Object.entries(labels).map(([key, label]) => (
        <div key={key} className="flex items-center gap-2 text-xs">
          <span className="w-20 text-gray-500">{label}</span>
          <div className="flex-1 bg-gray-800 rounded-full h-2">
            <div
              className="bg-indigo-500 h-2 rounded-full transition-all duration-500"
              style={{ width: `${((takeaways[key] || 0) / max) * 100}%` }}
            />
          </div>
          <span className="text-gray-600 w-4">{takeaways[key] || 0}</span>
        </div>
      ))}
    </div>
  )
}
