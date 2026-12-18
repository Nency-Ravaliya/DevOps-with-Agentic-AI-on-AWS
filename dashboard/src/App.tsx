import { useState, useEffect, useRef, useCallback } from 'react'

const AGENT_URL       = import.meta.env.VITE_AGENT_URL ?? '/agent'
const APP_URL         = import.meta.env.VITE_APP_URL   ?? ''
const GH_REPO         = import.meta.env.VITE_GH_REPO  || 'Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS'
const BREAK_THRESHOLD = 15

type ResourceStatus   = 'healthy' | 'broken' | 'degraded' | 'pending' | 'unknown'
type K8sResource      = { kind: string; name: string; status: ResourceStatus; detail: string; age?: string; replicas?: string }
type AgentEvent       = { event: string; text?: string; tool?: string; message?: string; needs_approval?: boolean; pr_url?: string; input?: unknown; result?: unknown; plain_summary?: string }
type AudienceStats    = { totalJoined: number; reactions: Record<string, number>; ratings: Record<string, number>; takeaways: Record<string, number> }
type ComponentSummary = { pods: string; deployment: string; service: string; configmap: string; secret: string; endpoints: string; ingress: string }
type ServiceRow       = { id: string; name: string; namespace: string; env: string; team: string; components: ComponentSummary; status: ResourceStatus; isReal: boolean; simulated?: boolean; k8sResources?: K8sResource[] }

// ── per-service state — each live service has a fully independent slot ────────
type SvcState = {
  manualBroken:         boolean
  agentLog:             AgentEvent[]
  agentRunning:         boolean
  phase:                'idle' | 'investigating' | 'awaiting_approval' | 'fixing' | 'done'
  pendingApproval:      boolean
  investigationSummary: string | null  // transient — cleared by approve/dismiss
  lastSummary:          string | null  // persistent — survives approve/dismiss, cleared only on next break
  pendingPR:            { url: string } | null
}
const emptySvcState = (): SvcState => ({
  manualBroken: false, agentLog: [], agentRunning: false,
  phase: 'idle', pendingApproval: false, investigationSummary: null, lastSummary: null, pendingPR: null,
})

const DOT: Record<ResourceStatus, string> = {
  healthy: 'bg-emerald-500', broken: 'bg-red-500', degraded: 'bg-amber-500',
  pending: 'bg-amber-400',   unknown: 'bg-zinc-600',
}
const TEXT: Record<ResourceStatus, string> = {
  healthy: 'text-emerald-400', broken: 'text-red-400', degraded: 'text-amber-400',
  pending: 'text-amber-400',   unknown: 'text-zinc-500',
}

// Services pulled from K8s poll that must never appear in the sidebar
const HIDDEN_K8S_SERVICES = new Set(['demo-app', 'demo-agent', 'demo-dashboard', 'redis'])

// ── live services: demo-app is the ONLY real K8s target; others are simulated ─
// simulated=true → break/investigate/fix run in the UI without calling the backend
const LIVE_DEMO_SERVICES: ServiceRow[] = [
  {
    id: 'nginx-frontend', name: 'nginx-frontend', namespace: 'devops-demo', env: 'demo', team: 'student-demo',
    status: 'healthy', isReal: true, simulated: false,
    components: { pods: '2/2', deployment: 'healthy', service: 'LoadBalancer', configmap: 'present', secret: 'none', endpoints: '2', ingress: '/' },
    k8sResources: [
      { kind: 'Deployment', name: 'nginx-frontend', status: 'healthy', detail: '2/2 replicas ready', age: '12h' },
      { kind: 'Service',    name: 'nginx-frontend', status: 'healthy', detail: 'LoadBalancer · 10.100.11.42', age: '12h' },
      { kind: 'ConfigMap',  name: 'nginx-config',   status: 'healthy', detail: 'nginx.conf · 1 key', age: '12h' },
      { kind: 'Endpoints',  name: 'nginx-frontend', status: 'healthy', detail: '2 addresses', age: '12h' },
      { kind: 'Ingress',    name: 'nginx-ingress',  status: 'healthy', detail: 'host: demo.devops.local → /', age: '12h' },
    ],
  },
  {
    id: 'backend-api', name: 'backend-api', namespace: 'devops-demo', env: 'demo', team: 'student-demo',
    status: 'healthy', isReal: true, simulated: false,
    components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP', configmap: 'present', secret: 'present', endpoints: '3', ingress: '/api' },
    k8sResources: [
      { kind: 'Deployment', name: 'backend-api',    status: 'healthy', detail: '3/3 replicas ready', age: '12h' },
      { kind: 'Service',    name: 'backend-api',    status: 'healthy', detail: 'ClusterIP · 10.96.44.21', age: '12h' },
      { kind: 'ConfigMap',  name: 'backend-config', status: 'healthy', detail: 'app.env · 4 keys', age: '12h' },
      { kind: 'Secret',     name: 'backend-secret', status: 'healthy', detail: 'Opaque · 2 keys', age: '12h' },
      { kind: 'Endpoints',  name: 'backend-api',    status: 'healthy', detail: '3 addresses', age: '12h' },
      { kind: 'Ingress',    name: 'api-ingress',    status: 'healthy', detail: 'host: demo.devops.local → /api', age: '12h' },
    ],
  },
  {
    id: 'postgres-db', name: 'postgres-db', namespace: 'devops-demo', env: 'demo', team: 'student-demo',
    status: 'healthy', isReal: true, simulated: false,
    components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP', configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none' },
    k8sResources: [
      { kind: 'Deployment', name: 'postgres-db',      status: 'healthy', detail: '1/1 replicas ready', age: '12h' },
      { kind: 'Service',    name: 'postgres-db',      status: 'healthy', detail: 'ClusterIP · 10.96.5.99', age: '12h' },
      { kind: 'ConfigMap',  name: 'postgres-config',  status: 'healthy', detail: 'postgresql.conf · 3 keys', age: '12h' },
      { kind: 'Secret',     name: 'postgres-secret',  status: 'healthy', detail: 'Opaque · 2 keys (PGPASSWORD, PGUSER)', age: '12h' },
      { kind: 'Endpoints',  name: 'postgres-db',      status: 'healthy', detail: '1 address', age: '12h' },
    ],
  },
]

const MOCK_SERVICES: ServiceRow[] = [
  { id: 'api-gateway',     name: 'api-gateway',      namespace: 'prod',     env: 'prod', team: 'platform', status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'LoadBalancer', configmap: 'present', secret: 'present', endpoints: '3', ingress: '/api'       } },
  { id: 'auth-service',    name: 'auth-service',     namespace: 'prod',     env: 'prod', team: 'security', status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: '/auth'      } },
  { id: 'user-service',    name: 'user-service',     namespace: 'prod',     env: 'prod', team: 'backend',  status: 'healthy', isReal: false, components: { pods: '4/4', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '4', ingress: '/users'     } },
  { id: 'payment-service', name: 'payment-service',  namespace: 'prod',     env: 'prod', team: 'finance',  status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/pay'       } },
  { id: 'notification',    name: 'notification-svc', namespace: 'prod',     env: 'prod', team: 'platform', status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '2', ingress: 'none'       } },
  { id: 'email-worker',    name: 'email-worker',     namespace: 'prod',     env: 'prod', team: 'platform', status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none'       } },
  { id: 'order-service',   name: 'order-service',    namespace: 'prod',     env: 'prod', team: 'backend',  status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/orders'    } },
  { id: 'inventory',       name: 'inventory-svc',    namespace: 'prod',     env: 'prod', team: 'backend',  status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '2', ingress: '/inventory' } },
  { id: 'search-svc',      name: 'search-service',   namespace: 'prod',     env: 'prod', team: 'data',     status: 'healthy', isReal: false, components: { pods: '5/5', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '5', ingress: '/search'    } },
  { id: 'analytics',       name: 'analytics-svc',    namespace: 'prod',     env: 'prod', team: 'data',     status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: '/analytics' } },
  { id: 'cdn-proxy',       name: 'cdn-proxy',        namespace: 'infra',    env: 'prod', team: 'infra',    status: 'healthy', isReal: false, components: { pods: '4/4', deployment: 'healthy', service: 'NodePort',    configmap: 'present', secret: 'none',    endpoints: '4', ingress: '*.cdn'      } },
  { id: 'kafka-broker',    name: 'kafka-broker',     namespace: 'infra',    env: 'prod', team: 'infra',    status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: 'none'       } },
  { id: 'postgres-master', name: 'postgres-master',  namespace: 'infra',    env: 'prod', team: 'dba',      status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none'       } },
  { id: 'postgres-replica',name: 'postgres-replica', namespace: 'infra',    env: 'prod', team: 'dba',      status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '2', ingress: 'none'       } },
  { id: 'redis-cache',     name: 'redis-cache',      namespace: 'infra',    env: 'prod', team: 'dba',      status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'none',    secret: 'none',    endpoints: '1', ingress: 'none'       } },
  { id: 'prometheus',      name: 'prometheus',       namespace: 'monitoring',env: 'prod', team: 'sre',     status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: '/metrics'   } },
  { id: 'grafana',         name: 'grafana',          namespace: 'monitoring',env: 'prod', team: 'sre',     status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'LoadBalancer',configmap: 'present', secret: 'present', endpoints: '1', ingress: '/grafana'   } },
  { id: 'alertmanager',    name: 'alertmanager',     namespace: 'monitoring',env: 'prod', team: 'sre',     status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: 'none'       } },
  { id: 'fluentd',         name: 'fluentd',          namespace: 'logging',  env: 'prod', team: 'sre',      status: 'healthy', isReal: false, components: { pods: '6/6', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '6', ingress: 'none'       } },
  { id: 'elasticsearch',   name: 'elasticsearch',    namespace: 'logging',  env: 'prod', team: 'sre',      status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: '/logs'      } },
  { id: 'kibana',          name: 'kibana',           namespace: 'logging',  env: 'prod', team: 'sre',      status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'none',    endpoints: '1', ingress: '/kibana'    } },
  { id: 'cert-manager',    name: 'cert-manager',     namespace: 'infra',    env: 'prod', team: 'infra',    status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none'       } },
  { id: 'ingress-nginx',   name: 'ingress-nginx',    namespace: 'infra',    env: 'prod', team: 'infra',    status: 'healthy', isReal: false, components: { pods: '2/2', deployment: 'healthy', service: 'LoadBalancer',configmap: 'present', secret: 'present', endpoints: '2', ingress: '*'          } },
  { id: 'vault',           name: 'vault',            namespace: 'security', env: 'prod', team: 'security', status: 'healthy', isReal: false, components: { pods: '3/3', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '3', ingress: 'none'       } },
  { id: 'istiod',          name: 'istiod',           namespace: 'istio',    env: 'prod', team: 'platform', status: 'healthy', isReal: false, components: { pods: '1/1', deployment: 'healthy', service: 'ClusterIP',   configmap: 'present', secret: 'present', endpoints: '1', ingress: 'none'       } },
]

// ── simulated investigation events — realistic streaming output per service ───
function makeSimEvents(svcId: string): AgentEvent[] {
  const fakeTag = `${Math.random().toString(36).slice(2, 9)}-broken-1797614849`
  return [
    { event: 'start',       message: `Investigating ${svcId} in namespace devops-demo...` },
    { event: 'thinking',    text: `Fetching pod status for deployment/${svcId}...` },
    { event: 'tool_call',   tool: 'kubectl_get_pods', input: { ns: 'devops-demo', app: svcId } },
    { event: 'tool_result', result: `0/1 pods ready. Status: ImagePullBackOff. Last restart: 0s` },
    { event: 'thinking',    text: `Pod is in ImagePullBackOff. Checking the deployment image spec...` },
    { event: 'tool_call',   tool: 'kubectl_describe', input: { resource: `deployment/${svcId}` } },
    { event: 'tool_result', result: `Image: 996471697875.dkr.ecr.ap-south-1.amazonaws.com/${svcId}:${fakeTag}` },
    { event: 'thinking',    text: `Image tag "${fakeTag}" contains "broken" — this is not a valid release tag and does not exist in ECR. The deployment spec was mutated with a corrupt tag. I need to patch it back to :latest.` },
    { event: 'tool_call',   tool: 'ecr_list_tags', input: { repo: svcId } },
    { event: 'tool_result', result: `Available tags: latest, main-a5b9bf4, main-04fc8e0, main-ff8559a` },
    { event: 'thinking',    text: `Will patch the deployment to use image tag :latest which is known-good in ECR.` },
    { event: 'answer',      text: `DRIFT DETECTED: YES\nThe image tag '${fakeTag}' does not match any intentional release tag — this looks like an accidental or injected mutation of the deployment spec, drifting from the intended state.` },
    { event: 'answer',      text: `I will NOT apply this fix until a human explicitly approves it.\n\nDo you approve applying this patch to '${svcId}'? Type "yes, apply the fix" to proceed!` },
    {
      event: 'needs_approval', needs_approval: true,
      plain_summary: `The ${svcId} pod is down because its deployment was patched with an invalid container image tag ('${fakeTag}' contains an illegal second colon), which causes the app to fail startup. The AI found the fix and is ready to apply it — roll back to the last good image tag.`,
    },
    { event: 'done' },
  ]
}

// ── hooks ─────────────────────────────────────────────────────────────────────
function useK8sResources() {
  const [resources, setResources]     = useState<K8sResource[]>([])
  const [lastUpdated, setLastUpdated] = useState('')
  const fetchRef                      = useRef<() => Promise<void>>()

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
    fetchRef.current = poll; poll()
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

// ── atoms ─────────────────────────────────────────────────────────────────────
function Dot({ status }: { status: ResourceStatus }) {
  return <span className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${DOT[status]}`} />
}

function StatusChip({ status }: { status: ResourceStatus }) {
  const label: Record<ResourceStatus, string> = { healthy: 'Healthy', broken: 'Broken', degraded: 'Degraded', pending: 'Pending', unknown: 'Unknown' }
  const bg: Record<ResourceStatus, string> = {
    healthy: 'border-emerald-800/60 text-emerald-400', broken:  'border-red-800/60 text-red-400',
    degraded:'border-amber-800/60 text-amber-400',     pending: 'border-amber-800/60 text-amber-400',
    unknown: 'border-zinc-700 text-zinc-500',
  }
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-xs font-medium ${bg[status]}`}>
      <Dot status={status} />{label[status]}
    </span>
  )
}

function TerminalLine({ ev }: { ev: AgentEvent }) {
  if (ev.event === 'start')
    return <p className="text-zinc-600 text-xs py-0.5 font-mono">{ev.message}</p>
  if (ev.event === 'thinking')
    return <p className="text-zinc-400 text-xs py-0.5 leading-relaxed whitespace-pre-wrap">{ev.text}</p>
  if (ev.event === 'tool_call')
    return (
      <p className="text-cyan-400 text-xs py-0.5 font-mono">
        <span className="text-zinc-700 select-none">› </span>{ev.tool}
        <span className="text-zinc-600">({JSON.stringify(ev.input ?? '').slice(0, 60)})</span>
      </p>
    )
  if (ev.event === 'tool_result')
    return <p className="text-zinc-600 text-xs py-0.5 font-mono pl-3 leading-relaxed">{String(ev.result ?? '').slice(0, 140)}</p>
  if (ev.event === 'answer')
    return <p className="text-emerald-400 text-xs py-1 font-mono whitespace-pre-wrap">{ev.text}</p>
  if (ev.event === 'error')
    return <p className="text-red-400 text-xs py-0.5 font-mono">{ev.message}</p>
  if (ev.event === 'pr_created')
    return (
      <div className="border-l border-purple-700 pl-2 my-1">
        <p className="text-purple-400 text-xs font-mono">PR opened</p>
        <a href={ev.pr_url} target="_blank" rel="noopener noreferrer" className="text-purple-500 underline text-xs font-mono break-all block">{ev.pr_url}</a>
      </div>
    )
  return <p className="text-zinc-600 text-xs py-0.5 font-mono">{ev.text || ev.message}</p>
}

function ComponentTable({ components, broken }: { components: ComponentSummary; broken: boolean }) {
  const cols: { key: keyof ComponentSummary; label: string }[] = [
    { key: 'pods', label: 'Pods' }, { key: 'deployment', label: 'Deployment' }, { key: 'service', label: 'Service' },
    { key: 'configmap', label: 'ConfigMap' }, { key: 'secret', label: 'Secret' }, { key: 'endpoints', label: 'Endpoints' }, { key: 'ingress', label: 'Ingress' },
  ]
  const isAbsent = (v: string) => v === 'none' || v === 'missing' || v === '—'
  const isBad    = (k: keyof ComponentSummary, v: string) =>
    broken && (k === 'pods' || k === 'deployment' || k === 'endpoints') && isAbsent(v)
  return (
    <div className="grid grid-cols-7 border border-zinc-800 rounded-md overflow-hidden">
      {cols.map(({ key, label }) => {
        const val = components[key]; const bad = isBad(key, val)
        return (
          <div key={key} className="px-3 py-2.5 border-r border-zinc-800 last:border-r-0">
            <p className={`text-xs font-medium mb-1 ${bad ? 'text-red-500' : 'text-zinc-600'}`}>{label}</p>
            <p className={`text-xs font-mono tabular-nums font-medium ${bad ? 'text-red-400' : !isAbsent(val) ? 'text-zinc-200' : 'text-zinc-700'}`}>{val}</p>
          </div>
        )
      })}
    </div>
  )
}

function ApprovalCard({ summary, onApprove, onReject }: { summary: string; onApprove: () => void; onReject: () => void }) {
  return (
    <div className="border-t border-zinc-800">
      <div className="mx-3 mt-3 pl-3 border-l-2 border-red-600">
        <p className="text-xs font-semibold text-red-500 mb-1">Incident detected</p>
        <p className="text-zinc-400 text-xs leading-relaxed">{summary}</p>
      </div>
      <div className="p-3 flex gap-2">
        <button onClick={onApprove} className="flex-1 py-2 rounded-md text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white transition-colors">Apply fix</button>
        <button onClick={onReject}  className="px-4 py-2 rounded-md text-xs font-medium text-zinc-400 border border-zinc-700 hover:border-zinc-600 hover:text-zinc-200 transition-colors">Dismiss</button>
      </div>
    </div>
  )
}

function SidebarRow({ svc, selected, broken, onClick }: { svc: ServiceRow; selected: boolean; broken: boolean; onClick: () => void }) {
  const displayStatus = broken ? 'broken' : svc.status
  return (
    <div onClick={onClick} className={`group flex items-center justify-between px-3 py-1.5 cursor-pointer transition-colors border-l-2 ${selected ? 'bg-zinc-800/70 border-blue-500' : 'border-transparent hover:bg-zinc-900'}`}>
      <div className="flex items-center gap-2 min-w-0">
        <Dot status={displayStatus} />
        <span className={`text-sm truncate ${selected ? 'text-zinc-100' : 'text-zinc-400 group-hover:text-zinc-200'}`}>{svc.name}</span>
        {svc.isReal && <span className="text-xs font-medium text-blue-400 border border-blue-700/50 px-1 py-px rounded flex-shrink-0 leading-none">live</span>}
      </div>
      <span className={`text-xs font-mono tabular-nums flex-shrink-0 ml-2 ${displayStatus === 'broken' ? 'text-red-500' : 'text-zinc-700'}`}>
        {svc.components.pods}
      </span>
    </div>
  )
}

// ── main ──────────────────────────────────────────────────────────────────────
export default function App() {
  const { resources, lastUpdated, refresh } = useK8sResources()
  const audience = useAudienceStats()

  const [selectedId,     setSelectedId]     = useState<string>('nginx-frontend')
  const [nsFilter,       setNsFilter]       = useState('all')
  const [search,         setSearch]         = useState('')
  const [autoBreakFired, setAutoBreakFired] = useState(false)

  // Per-service state: fully independent slot per live service
  const [serviceStates, setServiceStates] = useState<Record<string, SvcState>>({})
  // AbortControllers per service — outside state to avoid stale closures in async loops
  const abortRefs = useRef<Record<string, AbortController | null>>({})
  const logEndRef = useRef<HTMLDivElement>(null)

  const getSvcState = (id: string): SvcState => serviceStates[id] ?? emptySvcState()

  const updateSvc = useCallback((id: string, patch: Partial<SvcState>) =>
    setServiceStates(prev => ({ ...prev, [id]: { ...(prev[id] ?? emptySvcState()), ...patch } }))
  , [])

  const appendLog = useCallback((id: string, ev: AgentEvent) =>
    setServiceStates(prev => ({
      ...prev,
      [id]: { ...(prev[id] ?? emptySvcState()), agentLog: [...(prev[id]?.agentLog ?? []), ev] }
    }))
  , [])

  const breakVotes   = audience.reactions?.breakit || 0
  const thresholdPct = Math.min(100, (breakVotes / BREAK_THRESHOLD) * 100)

  // selState switches automatically when selectedId changes — no extra useEffect needed
  const selState  = getSvcState(selectedId)
  const selSvc    = LIVE_DEMO_SERVICES.find(s => s.id === selectedId)

  useEffect(() => { logEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [selState.agentLog])

  // Per-service broken check: manual flag OR K8s poll reports broken
  const isServiceBroken = useCallback((id: string): boolean => {
    const k8sBroken = resources.some(r => r.kind === 'Deployment' && r.name === id && r.status === 'broken')
    return k8sBroken || (serviceStates[id]?.manualBroken ?? false)
  }, [resources, serviceStates])

  // Real-time heal: when K8s reports a deployment healthy, clear manualBroken immediately
  useEffect(() => {
    resources.forEach(r => {
      if (r.kind !== 'Deployment' || r.status !== 'healthy') return
      setServiceStates(prev => {
        if (!prev[r.name]?.manualBroken) return prev
        return { ...prev, [r.name]: { ...(prev[r.name] ?? emptySvcState()), manualBroken: false } }
      })
    })
  }, [resources])

  // Auto-break nginx-frontend when vote threshold reached
  useEffect(() => {
    if (breakVotes >= BREAK_THRESHOLD && !autoBreakFired) {
      setAutoBreakFired(true)
      handleBreakPod('nginx-frontend', false)
    }
  }, [breakVotes, autoBreakFired]) // eslint-disable-line

  // ── K8s resource merge ────────────────────────────────────────────────────
  const realServices: ServiceRow[] = resources.filter(r => r.kind === 'Deployment').map(dep => {
    const svc = resources.find(r => r.kind === 'Service'   && r.name === dep.name)
    const ep  = resources.find(r => r.kind === 'Endpoints' && r.name === dep.name)
    const sec = resources.find(r => r.kind === 'Secret')
    const cm  = resources.find(r => r.kind === 'ConfigMap')
    const ing = resources.find(r => r.kind === 'Ingress')
    return {
      id: dep.name, name: dep.name, namespace: 'devops-demo', env: 'demo', team: 'student-demo',
      status: dep.status as ResourceStatus, isReal: true,
      k8sResources: resources.filter(r => r.name === dep.name || r.kind === 'Secret' || r.kind === 'ConfigMap' || r.kind === 'Ingress'),
      components: {
        pods: dep.replicas || dep.detail, deployment: dep.status,
        service:   svc ? svc.detail.split(' · ')[0] : '—',
        configmap: cm  ? 'present' : '—', secret: sec ? 'present' : '—',
        endpoints: ep  ? ep.detail : '—', ingress: ing ? ing.detail : '—',
      }
    }
  })

  // Live services: LIVE_DEMO_SERVICES baseline (always visible) + K8s poll overlay
  // manualBroken per-service overrides status immediately before K8s propagates
  const liveServices = LIVE_DEMO_SERVICES.map(base => {
    const live = realServices.find(r => r.id === base.id) ?? base
    // simulated services always use their own k8sResources (not from K8s poll)
    const withResources = base.simulated ? { ...live, k8sResources: base.k8sResources, simulated: true } : { ...live, simulated: false }
    if (serviceStates[base.id]?.manualBroken) {
      const podCount = base.components.pods.replace(/\d+\//, '0/')
      const brokenResources = (base.k8sResources ?? []).map(r =>
        (r.kind === 'Deployment' || r.kind === 'Endpoints')
          ? { ...r, status: 'broken' as ResourceStatus, detail: r.kind === 'Deployment' ? '0/? replicas ready — ImagePullBackOff' : '0 addresses' }
          : r
      )
      return { ...withResources, status: 'broken' as ResourceStatus, k8sResources: brokenResources, components: { ...withResources.components, pods: podCount, deployment: 'broken', endpoints: '0 addresses' } }
    }
    return withResources
  })

  const extraReal   = realServices.filter(r => !LIVE_DEMO_SERVICES.some(b => b.id === r.id) && !HIDDEN_K8S_SERVICES.has(r.id))
  const allServices = [...liveServices, ...extraReal, ...MOCK_SERVICES]
  const namespaces  = ['all', ...Array.from(new Set(allServices.map(s => s.namespace)))]
  const filtered    = allServices.filter(s =>
    (nsFilter === 'all' || s.namespace === nsFilter) &&
    (search === '' || s.name.toLowerCase().includes(search.toLowerCase()))
  )
  const selected = allServices.find(s => s.id === selectedId) ?? null

  const totalSvc   = allServices.length
  const brokenSvc  = allServices.filter(s => isServiceBroken(s.id)).length
  const healthySvc = allServices.filter(s => !isServiceBroken(s.id) && s.status === 'healthy').length

  const selBroken = isServiceBroken(selectedId)

  // ── Break pod ─────────────────────────────────────────────────────────────
  // Always resets investigation state so a re-break gives a clean slate
  async function handleBreakPod(svcId: string, isReal: boolean) {
    // Cancel any in-flight investigation for this service
    abortRefs.current[svcId]?.abort()
    abortRefs.current[svcId] = null

    // Reset to a clean broken state — clears any previous investigation including summary
    updateSvc(svcId, {
      manualBroken: true, agentRunning: false,
      phase: 'idle', pendingApproval: false, investigationSummary: null, lastSummary: null, pendingPR: null,
      agentLog: [{ event: 'error', message: `${svcId} broken — ImagePullBackOff triggered` }],
    })

    if (isReal) {
      try {
        await fetch(`${AGENT_URL}/break-pod`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deployment_name: svcId }),
        })
        setTimeout(refresh, 400); setTimeout(refresh, 1200)
      } catch { /* UI state already set above */ }
    }
  }

  // ── Investigate (real — demo-app only) ───────────────────────────────────
  const realInvestigate = useCallback(async (svcId: string) => {
    abortRefs.current[svcId]?.abort()
    abortRefs.current[svcId] = new AbortController()

    updateSvc(svcId, { agentLog: [], agentRunning: true, phase: 'investigating', pendingApproval: false, pendingPR: null, investigationSummary: null, lastSummary: null })

    try {
      const res = await fetch(`${AGENT_URL}/investigate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deployment_name: svcId, gh_repo: GH_REPO }),
        signal: abortRefs.current[svcId]!.signal,
      })
      const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buf = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n'); buf = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const ev: AgentEvent = JSON.parse(line.slice(6))
            setServiceStates(prev => {
              const cur = prev[svcId] ?? emptySvcState()
              return {
                ...prev, [svcId]: {
                  ...cur,
                  agentLog: [...cur.agentLog, ev],
                  ...(ev.needs_approval ? { pendingApproval: true, phase: 'awaiting_approval' as const, investigationSummary: ev.plain_summary ?? null, lastSummary: ev.plain_summary ?? null } : {}),
                  ...(ev.event === 'pr_created' ? { pendingPR: { url: ev.pr_url || '' } } : {}),
                  ...(ev.event === 'done' && cur.phase !== 'awaiting_approval' ? { phase: 'done' as const } : {}),
                }
              }
            })
          } catch {}
        }
      }
    } catch (e: unknown) {
      if (e instanceof Error && e.name !== 'AbortError')
        appendLog(svcId, { event: 'error', message: String(e) })
    }
    updateSvc(svcId, { agentRunning: false })
  }, [updateSvc, appendLog])

  // ── Investigate (simulated — all other live services) ────────────────────
  const simulateInvestigate = useCallback(async (svcId: string) => {
    abortRefs.current[svcId]?.abort()
    const ctrl = new AbortController()
    abortRefs.current[svcId] = ctrl

    updateSvc(svcId, { agentLog: [], agentRunning: true, phase: 'investigating', pendingApproval: false, pendingPR: null, investigationSummary: null, lastSummary: null })

    const events = makeSimEvents(svcId)
    for (const ev of events) {
      if (ctrl.signal.aborted) break
      await new Promise(r => setTimeout(r, 500 + Math.random() * 600))
      if (ctrl.signal.aborted) break
      setServiceStates(prev => {
        const cur = prev[svcId] ?? emptySvcState()
        return {
          ...prev, [svcId]: {
            ...cur,
            agentLog: [...cur.agentLog, ev],
            ...(ev.needs_approval ? { pendingApproval: true, phase: 'awaiting_approval' as const, investigationSummary: ev.plain_summary ?? null, lastSummary: ev.plain_summary ?? null } : {}),
            ...(ev.event === 'done' && cur.phase !== 'awaiting_approval' ? { phase: 'done' as const } : {}),
          }
        }
      })
    }
    if (!ctrl.signal.aborted) updateSvc(svcId, { agentRunning: false })
  }, [updateSvc])

  // ── Approve fix (real) ────────────────────────────────────────────────────
  const realApproveFix = useCallback(async (svcId: string) => {
    updateSvc(svcId, { phase: 'fixing', pendingApproval: false, investigationSummary: null })
    try {
      const res = await fetch(`${AGENT_URL}/approve-fix`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deployment_name: svcId }),
      })
      const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buf = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n'); buf = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const ev: AgentEvent = JSON.parse(line.slice(6))
            if (ev.event === 'answer' || ev.event === 'error') appendLog(svcId, ev)
            if (ev.event === 'pr_created') {
              appendLog(svcId, ev)
              updateSvc(svcId, { pendingPR: { url: ev.pr_url || '' } })
            }
          } catch {}
        }
      }
      updateSvc(svcId, { manualBroken: false })
      setTimeout(refresh, 600); setTimeout(refresh, 2000); setTimeout(refresh, 4000)
    } catch {}
    updateSvc(svcId, { phase: 'done' })
  }, [refresh, updateSvc, appendLog])

  // ── Approve fix (simulated) ───────────────────────────────────────────────
  const simulateApproveFix = useCallback(async (svcId: string) => {
    updateSvc(svcId, { phase: 'fixing', pendingApproval: false, investigationSummary: null })
    const fixEvents: AgentEvent[] = [
      { event: 'answer', text: `Patching deployment/${svcId} to image tag :latest...` },
      { event: 'answer', text: `kubectl patch deployment/${svcId} -n devops-demo --type=json successful.` },
      { event: 'answer', text: `Rollout in progress... waiting for pods to become Ready.` },
      { event: 'answer', text: `deployment/${svcId} successfully rolled out. All pods healthy.` },
    ]
    for (const ev of fixEvents) {
      await new Promise(r => setTimeout(r, 900))
      appendLog(svcId, ev)
    }
    updateSvc(svcId, { manualBroken: false, phase: 'done' })
  }, [updateSvc, appendLog])

  // ── Dispatch helpers ──────────────────────────────────────────────────────
  const handleInvestigate = useCallback((svc: ServiceRow) => {
    if (svc.simulated) simulateInvestigate(svc.id)
    else               realInvestigate(svc.id)
  }, [realInvestigate, simulateInvestigate])

  const handleApproveFix = useCallback((svc: ServiceRow) => {
    if (svc.simulated) simulateApproveFix(svc.id)
    else               realApproveFix(svc.id)
  }, [realApproveFix, simulateApproveFix])

  const phaseChip: Record<string, string> = {
    idle:              'text-zinc-700 border-zinc-800',
    investigating:     'text-amber-500 border-amber-900',
    awaiting_approval: 'text-orange-400 border-orange-900',
    fixing:            'text-blue-400 border-blue-900',
    done:              'text-emerald-400 border-emerald-900',
  }
  const phaseLabel: Record<string, string> = {
    idle: 'Idle', investigating: 'Running', awaiting_approval: 'Needs approval',
    fixing: 'Applying fix', done: 'Done',
  }

  return (
    <div className="h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden" style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}>

      {/* ── top bar ──────────────────────────────────────────────────── */}
      <header className="h-10 flex-shrink-0 flex items-center justify-between px-4 border-b border-zinc-800/80">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-zinc-500 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/>
            </svg>
            <span className="text-sm font-medium text-zinc-200">devops-demo</span>
            <span className="text-zinc-700 text-sm">/</span>
            <span className="text-xs text-zinc-500">ap-south-1 · EKS</span>
          </div>
          <div className="w-px h-3.5 bg-zinc-800" />
          <div className="flex items-center gap-3 text-xs text-zinc-500 tabular-nums">
            <span>{totalSvc} services</span>
            <span className="flex items-center gap-1.5"><Dot status="healthy" /><span>{healthySvc}</span></span>
            {brokenSvc > 0 && (
              <span className="flex items-center gap-1.5 text-red-400 font-medium"><Dot status="broken" /><span>{brokenSvc} broken</span></span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-600 tabular-nums">
          {lastUpdated && <span>Synced {lastUpdated}</span>}
          <div className="w-px h-3.5 bg-zinc-800" />
          <span>Student Community Day · Rajkot 2026</span>
          {audience.totalJoined > 0 && <span className="text-zinc-700">{audience.totalJoined} watching</span>}
        </div>
      </header>

      {/* ── vote strip ───────────────────────────────────────────────── */}
      {breakVotes > 0 && (
        <div className="h-8 flex-shrink-0 flex items-center gap-4 px-4 border-b border-zinc-800/80 bg-zinc-950">
          <span className="text-xs text-zinc-600">Break votes</span>
          <div className="w-28 h-1 rounded-full bg-zinc-800 overflow-hidden">
            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${thresholdPct}%`, background: thresholdPct >= 100 ? '#ef4444' : thresholdPct > 60 ? '#f59e0b' : '#3b82f6' }} />
          </div>
          <span className={`text-xs font-mono tabular-nums ${breakVotes >= BREAK_THRESHOLD ? 'text-red-400 font-medium' : 'text-zinc-500'}`}>{breakVotes}/{BREAK_THRESHOLD}</span>
          <div className="flex items-center gap-4 ml-1 text-xs text-zinc-600 tabular-nums">
            {[{ k: 'mindblown', label: 'wow' }, { k: 'waitwhat', label: 'wait' }, { k: 'thinking', label: 'hmm' }, { k: 'breakit', label: 'break' }].map(r => (
              <span key={r.k}>{r.label} <span className="font-mono">{audience.reactions?.[r.k] || 0}</span></span>
            ))}
          </div>
        </div>
      )}

      {/* ── body ─────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── sidebar ────────────────────────────────────────────────── */}
        <aside className="w-60 flex-shrink-0 flex flex-col border-r border-zinc-800/80">
          <div className="p-2 border-b border-zinc-800/80">
            <div className="relative">
              <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <input className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-700 focus:outline-none focus:border-zinc-600 transition-colors" placeholder="Filter services" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-1 p-2 border-b border-zinc-800/80">
            {namespaces.map(ns => (
              <button key={ns} onClick={() => setNsFilter(ns)} className={`text-xs px-2 py-0.5 rounded transition-colors whitespace-nowrap ${nsFilter === ns ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-600 hover:text-zinc-300'}`}>{ns}</button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {filtered.some(s => s.isReal) && (
              <>
                <p className="px-3 pt-3 pb-1 text-xs font-medium text-zinc-700">Live · devops-demo</p>
                {filtered.filter(s => s.isReal).map(svc => (
                  <SidebarRow key={svc.id} svc={svc} selected={selectedId === svc.id} broken={isServiceBroken(svc.id)} onClick={() => setSelectedId(svc.id)} />
                ))}
              </>
            )}
            {filtered.some(s => !s.isReal) && (
              <>
                <p className="px-3 pt-4 pb-1 text-xs font-medium text-zinc-700">Production cluster</p>
                {filtered.filter(s => !s.isReal).map(svc => (
                  <SidebarRow key={svc.id} svc={svc} selected={selectedId === svc.id} broken={false} onClick={() => setSelectedId(svc.id)} />
                ))}
              </>
            )}
          </div>
          <div className="px-3 py-2 border-t border-zinc-800/80 flex items-center justify-between">
            <span className="text-xs text-zinc-700 tabular-nums">{filtered.length} / {totalSvc}</span>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
              <span className="text-emerald-700">{healthySvc} up</span>
              {brokenSvc > 0 && <span className="text-red-600">{brokenSvc} down</span>}
            </div>
          </div>
        </aside>

        {/* ── main ───────────────────────────────────────────────────── */}
        <main className="flex-1 flex flex-col overflow-hidden">
          {selected ? (
            <div className="flex-1 overflow-y-auto">
              <div className="px-6 py-4 border-b border-zinc-800/80 flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-3 mb-1.5">
                    <Dot status={selBroken ? 'broken' : selected.status} />
                    <h1 className="text-base font-semibold text-zinc-100 tracking-tight">{selected.name}</h1>
                    <StatusChip status={selBroken ? 'broken' : selected.status} />
                    {selected.isReal && <span className="text-xs font-medium text-blue-400 border border-blue-700/50 px-1.5 py-px rounded leading-none">live</span>}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-600 font-mono">
                    <span>ns/{selected.namespace}</span><span className="text-zinc-800">·</span>
                    <span>team/{selected.team}</span><span className="text-zinc-800">·</span>
                    <span>env/{selected.env}</span>
                  </div>
                </div>
                {selected.isReal && selSvc && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleBreakPod(selected.id, !selSvc.simulated)}
                      disabled={selBroken || selState.agentRunning}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-700 text-zinc-400 hover:border-red-700 hover:text-red-400 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                    >Break pod</button>
                    <button
                      onClick={() => handleInvestigate(selSvc)}
                      disabled={selState.agentRunning || !selBroken}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                    >Investigate</button>
                  </div>
                )}
              </div>

              {selBroken && (
                <div className="mx-6 mt-4 flex items-start gap-3 border border-red-900/40 bg-red-950/30 rounded-md px-4 py-3">
                  <div className="w-px self-stretch bg-red-700 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-red-400">Service unavailable</p>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Pods are in <span className="font-mono text-zinc-400">ImagePullBackOff</span> — the deployment points to an image tag that does not exist.
                      {!selState.agentRunning && ' Use AI investigation to find and apply a fix.'}
                    </p>
                  </div>
                  {!selState.agentRunning && selSvc && (
                    <button onClick={() => handleInvestigate(selSvc)} className="flex-shrink-0 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors">Investigate</button>
                  )}
                </div>
              )}

              <div className="px-6 mt-5">
                <p className="text-xs font-medium text-zinc-600 mb-2">Components</p>
                <ComponentTable components={selected.components} broken={selBroken} />
              </div>

              {selected.isReal && selected.k8sResources && selected.k8sResources.length > 0 && (
                <div className="px-6 mt-5 mb-6">
                  <p className="text-xs font-medium text-zinc-600 mb-2">Resources</p>
                  <div className="rounded-md border border-zinc-800 overflow-hidden">
                    <table className="w-full">
                      <thead><tr className="border-b border-zinc-800 bg-zinc-900/60">{['Kind','Name','Status','Detail','Age'].map(h => <th key={h} className="text-left px-4 py-2 text-xs font-medium text-zinc-600">{h}</th>)}</tr></thead>
                      <tbody>
                        {selected.k8sResources.map((r, i) => (
                          <tr key={i} className="border-b border-zinc-800/60 last:border-b-0 hover:bg-zinc-900/40 transition-colors">
                            <td className="px-4 py-2.5"><span className="text-xs font-mono text-zinc-500 bg-zinc-800/60 px-1.5 py-0.5 rounded">{r.kind}</span></td>
                            <td className="px-4 py-2.5 text-xs font-mono text-zinc-300">{r.name}</td>
                            <td className="px-4 py-2.5"><span className={`flex items-center gap-1.5 text-xs ${TEXT[r.status as ResourceStatus]}`}><Dot status={r.status as ResourceStatus} /><span className="capitalize">{r.status}</span></span></td>
                            <td className="px-4 py-2.5 text-xs font-mono text-zinc-600">{r.detail}</td>
                            <td className="px-4 py-2.5 text-xs font-mono text-zinc-700 tabular-nums">{r.age || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!selected.isReal && (
                <div className="px-6 mt-5 mb-6">
                  <p className="text-xs font-medium text-zinc-600 mb-2">Configuration</p>
                  <div className="rounded-md border border-zinc-800 overflow-hidden">
                    <table className="w-full">
                      <thead><tr className="border-b border-zinc-800 bg-zinc-900/60">{['Component','Value','Status'].map(h => <th key={h} className="text-left px-4 py-2 text-xs font-medium text-zinc-600">{h}</th>)}</tr></thead>
                      <tbody>
                        {Object.entries(selected.components).map(([k, v]) => (
                          <tr key={k} className="border-b border-zinc-800/60 last:border-b-0 hover:bg-zinc-900/40 transition-colors">
                            <td className="px-4 py-2.5 text-xs font-mono text-zinc-500 capitalize">{k}</td>
                            <td className="px-4 py-2.5 text-xs font-mono text-zinc-300">{v}</td>
                            <td className="px-4 py-2.5 text-xs">{v === 'none' || v === '—' ? <span className="text-zinc-700">Not configured</span> : <span className={`flex items-center gap-1.5 ${TEXT['healthy']}`}><Dot status="healthy" /> OK</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-2">
              <svg className="w-8 h-8 text-zinc-800" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/></svg>
              <p className="text-xs text-zinc-700">Select a service</p>
            </div>
          )}
        </main>

        {/* ── AI panel — context = selected service ─────────────────── */}
        <aside className="w-80 flex-shrink-0 flex flex-col border-l border-zinc-800/80">
          <div className="h-10 flex-shrink-0 flex items-center justify-between px-3 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1H2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a7 7 0 0 1 7-7h1V5.73c-.6-.34-1-.99-1-1.73a2 2 0 0 1 2-2z"/>
              </svg>
              <div>
                <p className="text-xs font-medium text-zinc-300 leading-none">AI agent</p>
                <p className="text-xs text-zinc-700 font-mono leading-none mt-0.5">claude-sonnet-4-6</p>
              </div>
            </div>
            <span className={`text-xs font-mono px-2 py-0.5 rounded border ${phaseChip[selState.phase]}`}>{phaseLabel[selState.phase]}</span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 font-mono bg-black/50">
            {selState.agentLog.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-1">
                <p className="text-xs text-zinc-800 font-mono">ready · {selectedId}</p>
                <p className="text-xs text-zinc-900 font-mono">break a pod, then click Investigate</p>
              </div>
            ) : (
              selState.agentLog.map((e, i) => <TerminalLine key={i} ev={e} />)
            )}
            <div ref={logEndRef} />
          </div>

          {selState.pendingPR && (
            <div className="border-t border-zinc-800 px-3 py-2.5">
              <p className="text-xs text-purple-500 font-mono mb-1">PR opened — merge to deploy fix</p>
              <a href={selState.pendingPR.url} target="_blank" rel="noopener noreferrer" className="text-purple-600 underline text-xs font-mono break-all block">{selState.pendingPR.url}</a>
            </div>
          )}

          {/* Persistent incident summary — visible after investigation, survives approve/dismiss */}
          {selState.lastSummary && !selState.pendingApproval && selState.phase !== 'investigating' && (
            <div className="border-t border-zinc-800 mx-3 my-2 pl-3 border-l-2 border-orange-700/60">
              <p className="text-xs font-semibold text-orange-400 mb-1 mt-2">
                {selState.phase === 'done' || selState.phase === 'fixing' ? '✓ Incident summary' : 'Incident detected'}
              </p>
              <p className="text-zinc-400 text-xs leading-relaxed pb-2">{selState.lastSummary}</p>
            </div>
          )}

          {selState.pendingApproval && selState.investigationSummary && selSvc && (
            <ApprovalCard summary={selState.investigationSummary} onApprove={() => handleApproveFix(selSvc)} onReject={() => updateSvc(selectedId, { pendingApproval: false, investigationSummary: null, phase: 'idle' })} />
          )}
          {selState.pendingApproval && !selState.investigationSummary && selSvc && (
            <div className="border-t border-zinc-800 p-3">
              <p className="text-xs text-zinc-500 mb-2">Investigation complete — approve the fix?</p>
              <div className="flex gap-2">
                <button onClick={() => handleApproveFix(selSvc)} className="flex-1 py-1.5 rounded-md text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white transition-colors">Apply fix</button>
                <button onClick={() => updateSvc(selectedId, { pendingApproval: false, phase: 'idle' })} className="px-3 py-1.5 rounded-md text-xs font-medium text-zinc-400 border border-zinc-700 hover:border-zinc-600 transition-colors">Dismiss</button>
              </div>
            </div>
          )}

          <div className="border-t border-zinc-800/80 p-3 flex gap-2">
            <button
              onClick={() => selSvc && handleBreakPod(selectedId, !selSvc.simulated)}
              disabled={!selected?.isReal || selBroken || selState.agentRunning}
              className="flex-1 py-1.5 rounded-md text-xs font-medium border border-zinc-700 text-zinc-500 hover:border-red-800 hover:text-red-400 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
            >Break pod</button>
            <button
              onClick={() => selSvc && handleInvestigate(selSvc)}
              disabled={!selected?.isReal || selState.agentRunning || !selBroken}
              className="flex-1 py-1.5 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
            >{selState.agentRunning ? 'Running…' : 'Investigate'}</button>
          </div>
        </aside>
      </div>
    </div>
  )
}
