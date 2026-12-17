# URL Guide — DevOps Live Demo
> Student Community Day · Rajkot 2026

**Base URL (ELB):**
```
http://a280854b9bc0a4c6da365675b48bf69b-1168907984.ap-south-1.elb.amazonaws.com
```

---

## 1. Participant URLs (open on AUDIENCE phones via QR)

| URL | Who opens it | What they see |
|-----|-------------|---------------|
| `/` | Every student | **Join page** — enter name, get assigned an ID |
| `/react` | Students during demo | **Live reactions** — 4 buttons: 🚀 Mind blown / 😮 Wait what? / 🤔 Still here / 💥 Break it!! |
| `/vote` | Students at end of session | **Final poll** — star rating + "What did you learn?" + YouTube/LinkedIn CTA |

**QR code to show on projector:** point it at `http://<ELB>/` so students land on the join page.

---

## 2. Your Presenter URLs (open on YOUR laptop only)

| URL | What it does |
|-----|--------------|
| `http://<ELB>/admin` | **Basic admin panel** — shows total joined count, votes cast, star rating bars, "End Session" button |
| `http://localhost:5173` | **Full presenter dashboard** (React/Vite app, run locally — see below) |

The `/admin` page is built into the app and works immediately.

The `localhost:5173` dashboard is the **main control center** — it shows:
- Live pod status (healthy / CrashLoopBackOff)
- AI agent investigation log (streamed in real time)
- **✅ Approve Fix / ❌ Reject** buttons for human-in-the-loop
- Audience reaction counts
- "🔥 Break the pod" and "🤖 Investigate" buttons

---

## 3. How to run the Presenter Dashboard (localhost:5173)

```bash
cd /Users/nensiravaliya/Downloads/DevOps-with-Agentic-AI-on-AWS/dashboard

# Install deps (first time only)
npm install

# Create .env
cat > .env <<EOF
VITE_AGENT_URL=http://localhost:8000
VITE_APP_URL=http://a280854b9bc0a4c6da365675b48bf69b-1168907984.ap-south-1.elb.amazonaws.com
VITE_GH_REPO=Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS
EOF

# Port-forward the agent service to your laptop
kubectl port-forward -n devops-demo svc/demo-agent 8000:8000 &

# Start the dashboard
npm run dev
```

Then open `http://localhost:5173` on the presenter laptop.

---

## 4. API Endpoints (for reference / debugging)

| Endpoint | Method | What it does |
|----------|--------|--------------|
| `GET /api/health` | GET | Redis + app health check |
| `POST /api/join` | POST `{"name":"..."}` | Student joins session, returns `{id, name}` |
| `POST /api/react` | POST `{"emoji":"..."}` | Record a reaction |
| `GET /api/vote` | GET | Returns all vote/rating stats as JSON |
| `POST /api/vote` | POST `{"rating":5,"takeaway":"..."}` | Submit end-of-session vote |
| `GET /api/stream` | GET (SSE) | Server-sent events for live participant count |
| `POST http://localhost:8000/investigate` | POST `{"deployment_name":"demo-app"}` | Start AI agent investigation (SSE stream) |
| `POST http://localhost:8000/approve-fix` | POST | Approve the AI-suggested fix |
| `GET http://localhost:8000/pod-status/demo-app` | GET | Current pod phase + restart count |

---

## 5. Enable Bedrock Model Access (REQUIRED before demo)

The AI agent won't work until you do this — takes 2 minutes.

1. Open **AWS Console** → search "Bedrock" → open it
2. In the left sidebar: **Model access**
3. Make sure region is **ap-south-1 (Mumbai)** (top-right region selector)
4. Click **"Modify model access"**
5. Find **Anthropic → Claude claude-sonnet 4.5** → tick the checkbox
6. Scroll down → click **"Submit use case details"** → fill in:
   - Use case: *Internal demo / developer education*
   - Industry: *Education / Technology*
7. Click **Save changes**
8. Wait ~2 minutes → status changes from "Available to request" to **"Access granted"**

> You will see a form asking for use case details — just describe it as a developer demo for a student tech event.

---

## 6. Demo Flow (what you do on stage)

```
Act 1 → Students scan QR → open http://<ELB>/  → type name → joined!
         (you watch /admin — see count go up)

Act 2 → Students open /react → click reactions live

Act 3 → You click "Break the pod" in dashboard (localhost:5173)
         → demo-app goes CrashLoopBackOff

Act 4 → You click "Investigate" → AI agent streams its findings live
         → students watch the terminal-style log on projector

Act 5 → AI suggests fix → you click "✅ Approve Fix" → pod recovers

Act 6 → Students go to /vote → submit final rating
         → you show the results on projector
```

---

## 7. Quick Checks Before Going On Stage

```bash
# All pods green?
kubectl get pods -n devops-demo

# App health OK?
curl http://a280854b9bc0a4c6da365675b48bf69b-1168907984.ap-south-1.elb.amazonaws.com/api/health

# Bedrock working?
kubectl exec -n devops-demo deploy/demo-agent -- python3 -c "
import boto3; c=boto3.client('bedrock-runtime',region_name='ap-south-1')
r=c.converse(modelId='global.anthropic.claude-sonnet-4-5-20250929-v1:0',messages=[{'role':'user','content':[{'text':'say ok'}]}])
print(r['output']['message']['content'][0]['text'])
"

# Dashboard port-forward running?
kubectl port-forward -n devops-demo svc/demo-agent 8000:8000 &
# then open http://localhost:5173
```
