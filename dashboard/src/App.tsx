import { useState, useEffect, useRef, useCallback } from 'react'

const AGENT_URL = import.meta.env.VITE_AGENT_URL || 'http://localhost:8000'
const APP_URL   = import.meta.env.VITE_APP_URL   || 'http://localhost:3000'
const GH_REPO   = import.meta.env.VITE_GH_REPO  || 'Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS'
const BREAK_THRESHOLD = 15

type ResourceStatus = 'healthy' | 'broken' | 'degraded' | 'pending' | 'unknown'
type K8sResource = { kind: string; name: string; status: ResourceStatus; detail: string; age?: string; replicas?: string }
type AgentEvent = { event: string; text?: string; tool?: string; message?: string; needs_approval?: boolean; pr_url?: string; input?: unknown; result?: unknown; plain_summary?: string; summary?: string }
type AudienceStats = { totalJoined: number; reactions: Record<string, number>; ratings: Record<string, number>; takeaways: Record<string, number> }

// Static mock services to simulate a real production cluster
const MOCK_SERVICES: ServiceRow[] = [
  { id: 'api-gateway',     name: 'api-gateway',       namespace: 'prod',    env: 'prod',    team: 'platform',  components: { pods: '3/3', deployment: 'healthy', service: 'LoadBalancer', configmap: 'present', secret: 'present', endpoints: '3', ingress: '/api' }, status: 'healthy', isReal: false },
  { id: 'auth-service',    name: 'auth-service',      namespace: 'prod',    env: 'prod',    team: 'security',  components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: '/auth' }, status: 'healthy', isReal: false },
  { id: 'user-service',    name: 'user-service',      namespace: 'prod',    env: 'prod',    team: 'backend',   components: { pods: '4/4', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '4', ingress: '/users' }, status: 'healthy', isReal: false },
  { id: 'payment-service', name: 'payment-service',   namespace: 'prod',    env: 'prod',    team: 'finance',   components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/pay' }, status: 'healthy', isReal: false },
  { id: 'notification',    name: 'notification-svc',  namespace: 'prod',    env: 'prod',    team: 'platform',  components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '2', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'email-worker',    name: 'email-worker',      namespace: 'prod',    env: 'prod',    team: 'platform',  components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'order-service',   name: 'order-service',     namespace: 'prod',    env: 'prod',    team: 'backend',   components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/orders' }, status: 'healthy', isReal: false },
  { id: 'inventory',       name: 'inventory-svc',     namespace: 'prod',    env: 'prod',    team: 'backend',   components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '2', ingress: '/inventory' }, status: 'healthy', isReal: false },
  { id: 'search-svc',      name: 'search-service',    namespace: 'prod',    env: 'prod',    team: 'data',      components: { pods: '5/5', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '5', ingress: '/search' }, status: 'healthy', isReal: false },
  { id: 'analytics',       name: 'analytics-svc',     namespace: 'prod',    env: 'prod',    team: 'data',      components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: '/analytics' }, status: 'healthy', isReal: false },
  { id: 'cdn-proxy',       name: 'cdn-proxy',         namespace: 'infra',   env: 'prod',    team: 'infra',     components: { pods: '4/4', deployment: 'healthy', service: 'NodePort',    configmap: 'present', secret: 'none',    endpoints: '4', ingress: '*.cdn' }, status: 'healthy', isReal: false },
  { id: 'kafka-broker',    name: 'kafka-broker',      namespace: 'infra',   env: 'prod',    team: 'infra',     components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'postgres-master', name: 'postgres-master',   namespace: 'infra',   env: 'prod',    team: 'dba',       components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'postgres-slave',  name: 'postgres-replica',  namespace: 'infra',   env: 'prod',    team: 'dba',       components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'redis-cache',     name: 'redis-cache',       namespace: 'infra',   env: 'prod',    team: 'dba',       components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'none',    secret: 'none',    endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'prometheus',      name: 'prometheus',        namespace: 'monitor', env: 'prod',    team: 'sre',       components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: '/metrics' }, status: 'healthy', isReal: false },
  { id: 'grafana',         name: 'grafana',           namespace: 'monitor', env: 'prod',    team: 'sre',       components: { pods: '1/1', deployment: 'healthy', service: 'LoadBalancer',configmap: 'present', secret: 'present', endpoints: '1', ingress: '/grafana' }, status: 'healthy', isReal: false },
  { id: 'alertmanager',    name: 'alertmanager',      namespace: 'monitor', env: 'prod',    team: 'sre',       components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'fluentd',         name: 'fluentd',           namespace: 'logging', env: 'prod',    team: 'sre',       components: { pods: '6/6', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '6', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'elasticsearch',   name: 'elasticsearch',     namespace: 'logging', env: 'prod',    team: 'sre',       components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/logs' }, status: 'healthy', isReal: false },
  { id: 'kibana',          name: 'kibana',            namespace: 'logging', env: 'prod',    team: 'sre',       components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: '/kibana' }, status: 'healthy', isReal: false },
  { id: 'cert-manager',    name: 'cert-manager',      namespace: 'infra',   env: 'prod',    team: 'infra',     components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'ingress-nginx',   name: 'ingress-nginx',     namespace: 'infra',   env: 'prod',    team: 'infra',     components: { pods: '2/2', deployment: 'healthy', service: 'LoadBalancer',configmap: 'present', secret: 'present', endpoints: '2', ingress: '*' }, status: 'healthy', isReal: false },
  { id: 'vault',           name: 'vault',             namespace: 'security',env: 'prod',    team: 'security',  components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: 'none' }, status: 'healthy', isReal: false },
  { id: 'istio-pilot',     name: 'istiod',            namespace: 'istio',   env: 'prod',    team: 'platform',  components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none' }, status: 'healthy', isReal: false },
]

type ComponentSummary = { pods: string; deployment: string; service: string; configmap: string; secret: string; endpoints: string; ingress: string }
type ServiceRow = { id: string; name: string; namespace: string; env: string; team: string; components: ComponentSummary; status: ResourceStatus; isReal: boolean; k8sResources?: K8sResource[] }

const STATUS_COLOR: Record<ResourceStatus, string> = {
  healthy:  '#22c55e',
  broken:   '#ef4444',
  degraded: '#f59e0b',
  pending:  '#f59e0b',
  unknown:  '#6b7280',
}
const STATUS_DOT: Record<ResourceStatus, string> = {
  healthy:  'bg-green-500',
  broken:   'bg-red-500 animate-pulse',
  degraded: 'bg-yellow-500',
  pending:  'bg-yellow-500 animate-pulse',
  unknown:  'bg-gray-500',
}
const STATUS_BADGE: Record<ResourceStatus, string> = {
  healthy:  'text-green-400 bg-green-500/10',
  broken:   'text-red-400 bg-red-500/10',
  degraded: 'text-yellow-400 bg-yellow-500/10',
  pending:  'text-yellow-400 bg-yellow-500/10',
  unknown:  'text-gray-400 bg-gray-500/10',
}

function useK8sResources() {
  const [resources, setResources] = useState<K8sResource[]>([])
  const [lastUpdated, setLastUpdated] = useState('')
  const fetchRef = useRef<() => Promise<void>>()

  useEffect(() => {
    const poll = async () => {
      try {
        const r = await fetch(`${AGENT_URL}/k8s-resources`)
        if (!r.ok) return
        const data = await r.json()
        setResources(data.resources || [])
        setLastUpdated(new Date().toLocaleTimeString())
      } catch {}
    }
    fetchRef.current = poll
    poll()
    // 2s interval so status changes are visible within seconds during the demo
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [])

  const refresh = useCallback(() => { fetchRef.current?.() }, [])
  return { resources, lastUpdated, refresh }
}

function useAudienceStats() {
  const [stats, setStats] = useState<AudienceStats>({ totalJoined: 0, reactions: {}, ratings: {}, takeaways: {} })
  useEffect(() => {
    const poll = () => fetch(`${APP_URL}/api/vote`).then(r => r.json()).then(setStats).catch(() => {})
    poll(); const t = setInterval(poll, 3000); return () => clearInterval(t)
  }, [])
  return stats
}

function ComponentPill({ label, value, broken }: { label: string; value: string; broken?: boolean }) {
  const isMissing = value === 'none' || value === 'missing'
  const isPresent = value === 'present' || value.includes('/')
  return (
    <div className={`flex flex-col items-center px-3 py-2 rounded-lg border text-xs font-mono ${
      broken ? 'border-red-500/40 bg-red-500/10' :
      isMissing ? 'border-white/5 bg-white/3 opacity-50' :
      isPresent ? 'border-green-500/20 bg-green-500/5' :
      'border-white/10 bg-white/5'
    }`}>
      <span className={`text-[10px] uppercase tracking-wider mb-0.5 ${broken ? 'text-red-400' : 'text-white/40'}`}>{label}</span>
      <span className={broken ? 'text-red-300 font-bold' : isPresent ? 'text-green-400' : isMissing ? 'text-white/30' : 'text-white/70'}>{value}</span>
    </div>
  )
}

function AgentLogLine({ event }: { event: AgentEvent }) {
  if (event.event === 'thinking')    return <p className="text-yellow-300/80 text-xs py-0.5">💭 {event.text}</p>
  if (event.event === 'tool_call')   return <p className="text-cyan-300 text-xs py-0.5 font-mono">⚙ {event.tool}({JSON.stringify(event.input ?? '').slice(0,80)})</p>
  if (event.event === 'tool_result') return <p className="text-white/40 text-xs py-0.5 font-mono pl-3">↳ {String(event.result ?? '').slice(0,120)}</p>
  if (event.event === 'answer')      return <p className="text-green-300 text-xs py-1 font-semibold">✅ {event.text}</p>
  if (event.event === 'pr_created')  return (
    <div className="bg-purple-500/20 border border-purple-500/40 rounded-lg p-2 my-1">
      <p className="text-purple-300 font-bold text-xs">🔀 PR Created</p>
      <a href={event.pr_url} target="_blank" rel="noopener noreferrer" className="text-purple-400 underline text-xs">{event.pr_url}</a>
    </div>
  )
  if (event.event === 'error')       return <p className="text-red-400 text-xs py-0.5">✗ {event.message}</p>
  return <p className="text-white/50 text-xs py-0.5">{event.text || event.message}</p>
}

/** Plain-language summary card shown to the audience after investigation */
function IncidentSummaryCard({ summary, onApprove, onReject }: { summary: string; onApprove: () => void; onReject: () => void }) {
  return (
    <div className="mx-3 mb-3 rounded-xl overflow-hidden border border-orange-500/30" style={{ background: 'linear-gradient(135deg,rgba(249,115,22,0.08),rgba(234,88,12,0.04))' }}>
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-orange-500/20">
        <span className="text-lg">🚨</span>
        <div>
          <p className="text-orange-300 text-xs font-bold tracking-wide">INCIDENT DETECTED</p>
          <p className="text-orange-400/50 text-[10px]">AI investigation complete · awaiting approval</p>
        </div>
        <span className="ml-auto text-[9px] bg-orange-500/20 text-orange-300 px-2 py-0.5 rounded-full border border-orange-500/30 animate-pulse font-bold">LIVE</span>
      </div>

      {/* Plain-language summary */}
      <div className="px-3 py-3">
        <p className="text-white/80 text-xs leading-relaxed">{summary}</p>
      </div>

      {/* What is AI doing */}
      <div className="px-3 pb-2.5 flex items-start gap-2">
        <span className="text-[10px] text-white/30 leading-relaxed">
          🤖 The AI agent analysed live Kubernetes data, found the root cause, and prepared a one-click fix.
          A human must approve before anything changes.
        </span>
      </div>

      {/* Approve / Reject */}
      <div className="px-3 pb-3 flex gap-2">
        <button onClick={onApprove}
          className="flex-1 py-2 rounded-lg text-xs font-bold transition-all"
          style={{ background: 'linear-gradient(135deg,#22c55e,#16a34a)', color: '#fff' }}>
          ✅ Approve Fix
        </button>
        <button onClick={onReject}
          className="flex-1 py-2 rounded-lg text-xs font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/30 transition-all">
          ❌ Reject
        </button>
      </div>
    </div>
  )
}

export default function App() {
  const { resources, lastUpdated, refresh } = useK8sResources()
  const audience = useAudienceStats()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [agentLog, setAgentLog] = useState<AgentEvent[]>([])
  const [agentRunning, setAgentRunning] = useState(false)
  const [phase, setPhase] = useState<'idle'|'investigating'|'awaiting_approval'|'fixing'|'pr_raised'|'done'>('idle')
  const [pendingApproval, setPendingApproval] = useState<boolean>(false)
  const [pendingPR, setPendingPR] = useState<{ url: string; message: string }|null>(null)
  const [podBroken, setPodBroken] = useState(false)
  const [autoBreakFired, setAutoBreakFired] = useState(false)
  const [nsFilter, setNsFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [investigationSummary, setInvestigationSummary] = useState<string | null>(null)
  const logEndRef = useRef<HTMLDivElement>(null)

  const breakVotes = audience.reactions?.breakit || 0
  const thresholdPct = Math.min(100, (breakVotes / BREAK_THRESHOLD) * 100)

  useEffect(() => { logEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [agentLog])

  useEffect(() => {
    if (breakVotes >= BREAK_THRESHOLD && !autoBreakFired) { setAutoBreakFired(true); breakPod() }
  }, [breakVotes, autoBreakFired])

  // Build real service rows from K8s resources (recalculated on every poll)
  const realServices: ServiceRow[] = (() => {
    const deployments = resources.filter(r => r.kind === 'Deployment')
    return deployments.map(dep => {
      const svc = resources.find(r => r.kind === 'Service' && r.name === dep.name)
      const ep  = resources.find(r => r.kind === 'Endpoints' && r.name === dep.name)
      const sec = resources.find(r => r.kind === 'Secret')
      const cm  = resources.find(r => r.kind === 'ConfigMap')
      const ing = resources.find(r => r.kind === 'Ingress')
      return {
        id: dep.name, name: dep.name, namespace: 'devops-demo', env: 'demo', team: 'student-demo',
        status: dep.status as ResourceStatus,
        isReal: true,
        k8sResources: resources.filter(r => r.name === dep.name || r.kind === 'Secret' || r.kind === 'ConfigMap' || r.kind === 'Ingress'),
        components: {
          pods:       dep.replicas || dep.detail,
          deployment: dep.status,
          service:    svc ? svc.detail.split(' · ')[0] : 'none',
          configmap:  cm ? 'present' : 'none',
          secret:     sec ? 'present' : 'none',
          endpoints:  ep ? ep.detail : 'none',
          ingress:    ing ? ing.detail : 'none',
        }
      }
    })
  })()

  // Merge real + mock, real first
  const allServices = [...realServices, ...MOCK_SERVICES]
  const namespaces = ['all', ...Array.from(new Set(allServices.map(s => s.namespace)))]
  const filtered = allServices.filter(s =>
    (nsFilter === 'all' || s.namespace === nsFilter) &&
    (search === '' || s.name.includes(search.toLowerCase()))
  )

  // Always derive selected from live data so status updates without re-clicking
  const selected = selectedId
    ? (allServices.find(s => s.id === selectedId) ?? null)
    : null

  useEffect(() => {
    const broken = resources.some(r => r.kind === 'Deployment' && r.status === 'broken')
    setPodBroken(broken)
  }, [resources])

  const breakPod = useCallback(async () => {
    try {
      await fetch(`${AGENT_URL}/break-pod`, { method: 'POST' })
      setPodBroken(true)
      setAgentLog([{ event: 'error', message: '💥 demo-app deployment broken — ImagePullBackOff triggered' }])
      // Immediate + follow-up refresh so the sidebar turns red within ~1s
      setTimeout(refresh, 400)
      setTimeout(refresh, 1200)
    } catch {}
  }, [refresh])

  const startInvestigation = useCallback(async () => {
    if (agentRunning) return
    setAgentLog([]); setAgentRunning(true); setPendingApproval(false); setPendingPR(null)
    setPhase('investigating'); setInvestigationSummary(null)
    try {
      const res = await fetch(`${AGENT_URL}/investigate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deployment_name: 'demo-app', gh_repo: GH_REPO }),
      })
      const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event: AgentEvent = JSON.parse(line.slice(6))
            setAgentLog(prev => [...prev, event])
            if (event.needs_approval) {
              setPendingApproval(true)
              setPhase('awaiting_approval')
              if (event.plain_summary) setInvestigationSummary(event.plain_summary)
            }
            if (event.event === 'pr_created') { setPendingPR({ url: event.pr_url || '', message: event.message || '' }); setPhase('pr_raised') }
            if (event.event === 'done') setPhase(p => p === 'awaiting_approval' ? p : 'done')
          } catch {}
        }
      }
    } catch (e: unknown) { setAgentLog(prev => [...prev, { event: 'error', message: String(e) }]) }
    setAgentRunning(false)
  }, [agentRunning])

  const approveFix = useCallback(async () => {
    setPhase('fixing'); setPendingApproval(false); setInvestigationSummary(null)
    try {
      const res = await fetch(`${AGENT_URL}/approve-fix`, { method: 'POST' })
      const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event: AgentEvent = JSON.parse(line.slice(6))
            if (event.event === 'answer' || event.event === 'error') {
              setAgentLog(prev => [...prev, event])
            }
          } catch {}
        }
      }
      setPodBroken(false); setAutoBreakFired(false)
      // Rapid refresh so sidebar turns green quickly
      setTimeout(refresh, 600)
      setTimeout(refresh, 2000)
      setTimeout(refresh, 4000)
    } catch {}
    setPhase('done')
  }, [refresh])

  const totalSvc = allServices.length
  const brokenSvc = allServices.filter(s => s.status === 'broken').length
  const healthySvc = allServices.filter(s => s.status === 'healthy').length

  return (
    <div className="min-h-screen bg-[#080d14] text-white font-sans flex flex-col" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>

      {/* ── TOP NAV ── */}
      <header className="border-b border-white/8 px-5 py-2.5 flex items-center justify-between flex-shrink-0" style={{ background: '#0d1420' }}>
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center text-sm" style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}>☸</div>
            <div>
              <span className="font-black text-sm text-white">KubeOps</span>
              <span className="text-white/30 text-xs"> · devops-demo</span>
            </div>
          </div>
          <span className="text-white/20 text-xs border border-white/10 px-2 py-0.5 rounded-full">Student Community Day · Rajkot 2026</span>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
            <span className="text-green-400 font-mono">{healthySvc} healthy</span>
          </div>
          {brokenSvc > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse inline-block" />
              <span className="text-red-400 font-mono font-bold">{brokenSvc} broken</span>
            </div>
          )}
          <span className="text-white/20">|</span>
          <span className="text-white/40">Updated {lastUpdated || '—'}</span>
          <div className="bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 px-3 py-1 rounded-full text-xs font-semibold">
            👥 {audience.totalJoined} students joined
          </div>
        </div>
      </header>

      {/* ── VOTE BAR ── */}
      <div className="border-b border-white/8 px-5 py-2 flex items-center gap-4 flex-shrink-0" style={{ background: '#0a111c' }}>
        <span className="text-xs text-white/40 font-medium whitespace-nowrap">💥 Break threshold</span>
        <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: '#1a2235' }}>
          <div className="h-full rounded-full transition-all duration-700"
            style={{ width: `${thresholdPct}%`, background: thresholdPct >= 100 ? '#ef4444' : thresholdPct > 60 ? '#f59e0b' : '#6366f1' }} />
        </div>
        <span className={`text-xs font-mono font-bold ${breakVotes >= BREAK_THRESHOLD ? 'text-red-400' : 'text-white/50'}`}>
          {breakVotes}/{BREAK_THRESHOLD}
        </span>
        {breakVotes >= BREAK_THRESHOLD && (
          <span className="text-xs bg-red-500/20 text-red-300 px-2 py-0.5 rounded-full font-bold border border-red-500/30 animate-pulse">THRESHOLD HIT</span>
        )}
        <span className="text-white/20">|</span>
        {[{ k: 'mindblown', e: '🚀' }, { k: 'waitwhat', e: '😮' }, { k: 'thinking', e: '🤔' }, { k: 'breakit', e: '💥' }].map(r => (
          <div key={r.k} className="flex items-center gap-1">
            <span className="text-sm">{r.e}</span>
            <span className="text-xs font-mono text-white/60">{audience.reactions?.[r.k] || 0}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-1 overflow-hidden">

        {/* ── LEFT: SERVICE LIST ── */}
        <aside className="w-72 border-r border-white/8 flex flex-col flex-shrink-0" style={{ background: '#0a111c' }}>
          {/* Search + filter */}
          <div className="p-3 border-b border-white/8">
            <input
              className="w-full px-3 py-1.5 rounded-lg text-xs bg-white/5 border border-white/10 text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50 mb-2"
              placeholder="Search services..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div className="flex gap-1.5 flex-wrap">
              {namespaces.map(ns => (
                <button key={ns} onClick={() => setNsFilter(ns)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-all ${nsFilter === ns ? 'bg-indigo-500/30 border-indigo-500/60 text-indigo-300' : 'border-white/10 text-white/40 hover:border-white/20'}`}>
                  {ns}
                </button>
              ))}
            </div>
          </div>

          {/* Summary row */}
          <div className="px-3 py-2 border-b border-white/8 flex items-center justify-between">
            <span className="text-xs text-white/30 font-mono">{filtered.length} of {totalSvc} services</span>
            <div className="flex gap-2">
              <span className="text-xs text-green-400 font-mono">{healthySvc}↑</span>
              {brokenSvc > 0 && <span className="text-xs text-red-400 font-mono animate-pulse">{brokenSvc}↓</span>}
            </div>
          </div>

          {/* Service rows */}
          <div className="flex-1 overflow-y-auto">
            {/* Real services header */}
            <div className="px-3 pt-3 pb-1">
              <span className="text-[10px] text-indigo-400/70 uppercase tracking-widest font-bold">🎯 Live Demo Services</span>
            </div>
            {filtered.filter(s => s.isReal).map(svc => (
              <ServiceListItem key={svc.id} svc={svc} selected={selectedId === svc.id} onClick={() => setSelectedId(svc.id)} />
            ))}

            {/* Mock services header */}
            <div className="px-3 pt-4 pb-1">
              <span className="text-[10px] text-white/30 uppercase tracking-widest font-bold">📦 Production Cluster</span>
            </div>
            {filtered.filter(s => !s.isReal).map(svc => (
              <ServiceListItem key={svc.id} svc={svc} selected={selectedId === svc.id} onClick={() => setSelectedId(svc.id)} />
            ))}
          </div>
        </aside>

        {/* ── CENTER: SERVICE DETAIL ── */}
        <main className="flex-1 flex flex-col overflow-hidden">
          {selected ? (
            <div className="flex-1 overflow-y-auto p-6">
              {/* Header */}
              <div className="flex items-start justify-between mb-6">
                <div className="flex items-center gap-4">
                  <div className={`w-3 h-3 rounded-full ${STATUS_DOT[selected.status]}`} />
                  <div>
                    <h1 className="text-2xl font-black tracking-tight">{selected.name}</h1>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-xs font-mono text-white/40 bg-white/5 px-2 py-0.5 rounded">ns: {selected.namespace}</span>
                      <span className="text-xs font-mono text-white/40 bg-white/5 px-2 py-0.5 rounded">team: {selected.team}</span>
                      <span className="text-xs font-mono text-white/40 bg-white/5 px-2 py-0.5 rounded">env: {selected.env}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-semibold capitalize ${STATUS_BADGE[selected.status]}`}>
                        {selected.status}
                      </span>
                    </div>
                  </div>
                </div>
                {selected.isReal && (
                  <div className="flex gap-2">
                    <button onClick={breakPod} disabled={podBroken || agentRunning}
                      className="px-4 py-2 rounded-lg text-xs font-bold border border-red-500/40 text-red-400 hover:bg-red-500/10 disabled:opacity-30 transition-all">
                      💥 Break Pod
                    </button>
                    <button onClick={startInvestigation} disabled={agentRunning || !podBroken}
                      className="px-4 py-2 rounded-lg text-xs font-bold border border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/10 disabled:opacity-30 transition-all">
                      🤖 Investigate
                    </button>
                  </div>
                )}
              </div>

              {/* Alert banner if broken */}
              {selected.status === 'broken' && (
                <div className="mb-6 flex items-center gap-3 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">
                  <span className="text-red-400 text-lg">🔴</span>
                  <div>
                    <p className="text-red-300 font-bold text-sm">Service Down — Pods failing to start</p>
                    <p className="text-red-400/70 text-xs mt-0.5">Deployment is in ImagePullBackOff. Click <strong>Investigate</strong> to let AI find and fix the root cause.</p>
                  </div>
                  {!agentRunning && (
                    <button onClick={startInvestigation} disabled={agentRunning}
                      className="ml-auto px-5 py-2 rounded-lg text-sm font-bold text-white transition-all"
                      style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}>
                      🤖 Fix with AI
                    </button>
                  )}
                </div>
              )}

              {/* K8s Component Grid */}
              <div className="mb-6">
                <h2 className="text-xs font-bold text-white/40 uppercase tracking-widest mb-3">Kubernetes Components</h2>
                <div className="grid grid-cols-7 gap-2">
                  <ComponentPill label="Pods" value={selected.components.pods} broken={selected.status === 'broken'} />
                  <ComponentPill label="Deployment" value={selected.components.deployment} broken={selected.status === 'broken'} />
                  <ComponentPill label="Service" value={selected.components.service} />
                  <ComponentPill label="ConfigMap" value={selected.components.configmap} />
                  <ComponentPill label="Secret" value={selected.components.secret} />
                  <ComponentPill label="Endpoints" value={selected.components.endpoints} broken={selected.status === 'broken'} />
                  <ComponentPill label="Ingress" value={selected.components.ingress} />
                </div>
              </div>

              {/* Real K8s resource table */}
              {selected.isReal && selected.k8sResources && selected.k8sResources.length > 0 && (
                <div className="mb-6">
                  <h2 className="text-xs font-bold text-white/40 uppercase tracking-widest mb-3">Live Resource Details</h2>
                  <div className="rounded-xl overflow-hidden border border-white/8">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-white/8" style={{ background: '#0d1420' }}>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Kind</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Name</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Status</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Detail</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Age</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.k8sResources.map((r, i) => (
                          <tr key={i} className="border-b border-white/5 hover:bg-white/3 transition-colors">
                            <td className="px-4 py-2.5">
                              <span className="text-[10px] font-mono text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded">{r.kind}</span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-white/80">{r.name}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-1.5">
                                <span className={`w-1.5 h-1.5 rounded-full inline-block ${STATUS_DOT[r.status as ResourceStatus]}`} />
                                <span style={{ color: STATUS_COLOR[r.status as ResourceStatus] }} className="capitalize font-semibold">{r.status}</span>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-white/50 font-mono">{r.detail}</td>
                            <td className="px-4 py-2.5 text-white/30">{r.age || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Mock resource table for static services */}
              {!selected.isReal && (
                <div className="mb-6">
                  <h2 className="text-xs font-bold text-white/40 uppercase tracking-widest mb-3">Resource Overview</h2>
                  <div className="rounded-xl overflow-hidden border border-white/8">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-white/8" style={{ background: '#0d1420' }}>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Kind</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Value</th>
                          <th className="text-left px-4 py-2.5 text-white/30 font-semibold uppercase tracking-wider">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(selected.components).map(([k, v]) => (
                          <tr key={k} className="border-b border-white/5 hover:bg-white/3 transition-colors">
                            <td className="px-4 py-2.5">
                              <span className="text-[10px] font-mono text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded capitalize">{k}</span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-white/70">{v}</td>
                            <td className="px-4 py-2.5">
                              {v === 'none' ? <span className="text-white/30 text-[10px]">Not configured</span> :
                               <div className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" /><span className="text-green-400 text-[10px]">OK</span></div>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-white/20">
              <div className="text-6xl mb-4">☸️</div>
              <p className="text-lg font-semibold text-white/30">Select a service</p>
              <p className="text-sm mt-1 text-white/20">Click any service from the left panel to inspect its components</p>
            </div>
          )}
        </main>

        {/* ── RIGHT: AI AGENT ── */}
        <aside className="w-80 border-l border-white/8 flex flex-col flex-shrink-0" style={{ background: '#0a111c' }}>
          {/* Header */}
          <div className="border-b border-white/8 px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded flex items-center justify-center text-xs" style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}>🤖</div>
              <div>
                <p className="text-xs font-bold text-white">AI Agent</p>
                <p className="text-[10px] text-white/30">Claude AI · claude-sonnet-4-6</p>
              </div>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono border ${
              phase === 'idle'              ? 'bg-white/5 border-white/10 text-white/30' :
              phase === 'investigating'     ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400' :
              phase === 'awaiting_approval' ? 'bg-orange-500/10 border-orange-500/30 text-orange-400 animate-pulse' :
              phase === 'fixing'            ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' :
              phase === 'pr_raised'         ? 'bg-purple-500/10 border-purple-500/30 text-purple-400' :
                                             'bg-green-500/10 border-green-500/30 text-green-400'
            }`}>
              {phase === 'idle' ? 'Idle' : phase === 'investigating' ? '⟳ Running' : phase === 'awaiting_approval' ? '⚠ Approval' : phase === 'fixing' ? '⟳ Fixing' : phase === 'pr_raised' ? '🔀 PR raised' : '✓ Done'}
            </span>
          </div>

          {/* Log */}
          <div className="flex-1 overflow-y-auto p-3 font-mono">
            {agentLog.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-white/15 text-center">
                <p className="text-3xl mb-2">🤖</p>
                <p className="text-xs">Agent ready</p>
                <p className="text-[10px] mt-1 text-white/10">Break a pod then click Investigate</p>
              </div>
            ) : agentLog.map((e, i) => <AgentLogLine key={i} event={e} />)}
            <div ref={logEndRef} />
          </div>

          {/* Plain-language incident summary + approval */}
          {pendingApproval && investigationSummary && (
            <IncidentSummaryCard
              summary={investigationSummary}
              onApprove={approveFix}
              onReject={() => { setPendingApproval(false); setInvestigationSummary(null); setPhase('idle') }}
            />
          )}

          {/* Fallback approval (no summary) */}
          {pendingApproval && !investigationSummary && (
            <div className="mx-3 mb-2 bg-orange-500/10 border border-orange-500/30 rounded-xl p-3">
              <p className="text-orange-300 text-xs font-bold mb-2">⚠️ Approve AI Fix?</p>
              <div className="flex gap-2">
                <button onClick={approveFix} className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-green-500/20 text-green-400 hover:bg-green-500/30 transition-all">✅ Approve</button>
                <button onClick={() => { setPendingApproval(false); setPhase('idle') }} className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-all">❌ Reject</button>
              </div>
            </div>
          )}

          {pendingPR && (
            <div className="mx-3 mb-2 bg-purple-500/10 border border-purple-500/30 rounded-xl p-3">
              <p className="text-purple-300 text-xs font-bold mb-1">🔀 PR Raised — Merge to deploy fix</p>
              <a href={pendingPR.url} target="_blank" rel="noopener noreferrer" className="text-purple-400 underline text-[10px] block truncate">{pendingPR.url}</a>
              <p className="text-white/40 text-[10px] mt-1">Merge → CI/CD deploys → pod recovers</p>
            </div>
          )}

          {/* Action buttons */}
          <div className="border-t border-white/8 p-3 flex flex-col gap-2">
            <div className="flex gap-2">
              <button onClick={breakPod} disabled={podBroken || agentRunning}
                className="flex-1 py-2 rounded-lg text-xs font-bold border border-red-500/30 text-red-400 hover:bg-red-500/10 disabled:opacity-30 transition-all">
                💥 Break
              </button>
              <button onClick={startInvestigation} disabled={agentRunning || !podBroken}
                className="flex-1 py-2 rounded-lg text-xs font-bold border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/10 disabled:opacity-30 transition-all">
                🤖 Investigate
              </button>
            </div>
            <button onClick={() => fetch(`${APP_URL}/api/admin/end-session`, { method: 'POST' }).catch(() => {})}
              className="w-full py-2 rounded-lg text-xs font-bold border border-white/10 text-white/40 hover:bg-white/5 transition-all">
              🔚 End Session
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}

function ServiceListItem({ svc, selected, onClick }: { svc: ServiceRow; selected: boolean; onClick: () => void }) {
  return (
    <div onClick={onClick} className={`px-3 py-2.5 cursor-pointer transition-all border-l-2 ${
      selected ? 'border-indigo-500 bg-indigo-500/10' : 'border-transparent hover:bg-white/3'
    }`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${STATUS_DOT[svc.status]}`} />
          <span className={`text-xs font-medium truncate ${selected ? 'text-white' : 'text-white/70'}`}>{svc.name}</span>
          {svc.isReal && <span className="text-[9px] bg-indigo-500/20 text-indigo-400 px-1.5 py-0.5 rounded font-bold flex-shrink-0">LIVE</span>}
        </div>
        <div className="flex items-center gap-1 ml-2 flex-shrink-0">
          <span className="text-[9px] text-white/20 font-mono">{svc.components.pods}</span>
        </div>
      </div>
      <div className="flex items-center gap-1.5 mt-1 ml-3.5">
        <span className="text-[9px] text-white/20 font-mono">{svc.namespace}</span>
        <span className="text-[9px] text-white/10">·</span>
        <span className="text-[9px] text-white/20">{svc.team}</span>
      </div>
    </div>
  )
}
