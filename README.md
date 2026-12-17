# DevOps with Agentic AI on AWS

**Student Community Day Rajkot 2026 · by [@nensi1107](https://youtube.com/@nensi1107)**

End-to-end DevOps pipeline demo: GitHub Actions → Docker → ECR → EKS → Bedrock AI Agent.
Audience joins via QR, votes to break a live pod, watches AI investigate it, approves the fix.

---

## Project Structure

```
app/           Next.js 14  — audience join/react/vote/connect app
agent/         Python + FastAPI — Bedrock AI troubleshooting agent
dashboard/     React + Vite    — presenter control center (runs locally)
k8s/           Kubernetes manifests
.github/       GitHub Actions CI/CD pipeline
infra/
  setup.sh     — full automated setup (run once)
  teardown.sh  — full automated cleanup (run after event)
```

---

## Prerequisites (install once)

```bash
brew install awscli eksctl kubectl helm
aws configure
# Enter: Access Key, Secret Key, Region: ap-south-1, Output: json
```

Your IAM user needs these policies (AWS Console → IAM → Users → your user → Add permissions):

```
AmazonEKSClusterPolicy
AmazonEKSWorkerNodePolicy
AmazonEC2FullAccess
AWSCloudFormationFullAccess
IAMFullAccess
ElasticLoadBalancingFullAccess
AmazonEC2ContainerRegistryFullAccess
AmazonBedrockFullAccess
AutoScalingFullAccess
```

---

## Option A — Automated Setup (recommended, one command)

```bash
cd infra
bash setup.sh
```

This runs all 8 steps automatically:
1. Creates EKS cluster + node group (~15 min)
2. Connects kubectl
3. Creates namespace `devops-demo`
4. Creates 3 ECR repositories
5. Creates GitHub Actions OIDC role (no long-lived keys)
6. Creates Bedrock agent IAM role
7. Creates Kubernetes app secret
8. Verifies everything and prints the 4 GitHub secrets

---

## Option B — Manual Setup (step by step)

### Step 1 — Create EKS cluster

```bash
eksctl create cluster \
  --name devops-demo \
  --region ap-south-1 \
  --nodegroup-name standard-nodes \
  --node-type t3.medium \
  --nodes 2 \
  --nodes-min 1 \
  --nodes-max 3 \
  --managed \
  --with-oidc
```

Takes ~15 min. While it runs, do Steps 4 and 5.

### Step 2 — Connect kubectl

```bash
aws eks update-kubeconfig --region ap-south-1 --name devops-demo
kubectl get nodes
# Should show 2 nodes Ready
```

### Step 3 — Create namespace

```bash
kubectl create namespace devops-demo
```

### Step 4 — Create ECR repos

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGION=ap-south-1

for repo in devops-demo-app devops-demo-agent devops-demo-dashboard; do
  aws ecr create-repository --repository-name "$repo" --region $REGION 2>/dev/null || echo "$repo already exists"
done

echo "Registry: ${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com"
```

### Step 5 — GitHub Actions OIDC role

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# Create OIDC provider
aws iam create-open-id-connect-provider \
  --url "https://token.actions.githubusercontent.com" \
  --client-id-list "sts.amazonaws.com" \
  --thumbprint-list "6938fd4d98bab03faadb97b34396831e3780aea1"

# Create trust policy file
cat > /tmp/github-trust.json << 'EOF'
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringLike": {
        "token.actions.githubusercontent.com:sub": "repo:Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS:*"
      },
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
      }
    }
  }]
}
EOF
sed -i "" "s/ACCOUNT_ID/${ACCOUNT_ID}/" /tmp/github-trust.json

# Create role
aws iam create-role \
  --role-name github-actions-devops-demo \
  --assume-role-policy-document file:///tmp/github-trust.json

# Attach policies
aws iam attach-role-policy --role-name github-actions-devops-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPowerUser
aws iam attach-role-policy --role-name github-actions-devops-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonEKSClusterPolicy

# Allow role to deploy to EKS
eksctl create iamidentitymapping \
  --cluster devops-demo \
  --region ap-south-1 \
  --arn "arn:aws:iam::${ACCOUNT_ID}:role/github-actions-devops-demo" \
  --group system:masters \
  --username github-actions
```

### Step 6 — Kubernetes app secret

```bash
kubectl create secret generic demo-app-secrets \
  --namespace devops-demo \
  --from-literal=APP_SECRET_KEY="$(openssl rand -hex 32)"
```

### Step 7 — Verify

```bash
kubectl get nodes
kubectl get all -n devops-demo
kubectl get secret demo-app-secrets -n devops-demo
```

---

## GitHub Secrets (add after setup)

Go to: **github.com/Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS → Settings → Secrets and variables → Actions**

```
AWS_ROLE_ARN   = arn:aws:iam::<your-account-id>:role/github-actions-devops-demo
AWS_REGION     = ap-south-1
ECR_REGISTRY   = <your-account-id>.dkr.ecr.ap-south-1.amazonaws.com
EKS_CLUSTER    = devops-demo
```

setup.sh prints the exact values at the end.

---

## Enable Bedrock

AWS Console → Bedrock → Model access → ap-south-1 → **Enable: Claude claude-sonnet-4-5**

---

## First Deploy (triggers pipeline)

```bash
git add .
git commit -m "feat: DevOps Live — Student Community Day Rajkot 2026"
git push origin main
```

Watch at: github.com/Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS/actions

---

## Get App URL (after pipeline succeeds)

```bash
kubectl get service demo-app -n devops-demo
# Note the EXTERNAL-IP — this is your audience QR code URL
```

---

## Start Dashboard (presenter laptop, day of event)

```bash
cd dashboard
cp .env.example .env
# Edit .env with the EXTERNAL-IPs from kubectl get services
npm install
npm run dev
# Open http://localhost:5173 — put this on the projector
```

---

## Live Demo Runbook

### T-30 min: Pre-flight check

```bash
# All pods should be Running
kubectl get pods -n devops-demo

# App health check
curl http://<APP_EXTERNAL_IP>/api/health

# Start dashboard
cd dashboard && npm run dev
```

### Act 1 — The Push (~8 min)

1. Open `app/src/app/page.tsx` in VSCode on projector
2. Change one line (e.g. the subtitle text)
3. Save and push:

```bash
git add . && git commit -m "demo: live push" && git push
```

4. Switch to GitHub Actions tab — narrate each step as it runs
5. Show pod rollout:

```bash
kubectl rollout status deployment/demo-app -n devops-demo
```

### Act 2 — The QR (~3 min)

1. Show app URL / QR code on projector
2. Ask audience to scan and join
3. Watch join count on dashboard climb live
4. Let them react — show emoji counts on dashboard

### Act 3 — The Break (~2 min)

```bash
# Run this in a visible terminal split
kubectl apply -f k8s/broken-app.yaml
```

Watch dashboard turn red. Pods enter CrashLoopBackOff in ~90 sec.
Build the tension: *"Can AI figure out what broke?"*

### Act 4 — The Agent (~5 min)

1. Click **"Investigate with AI"** on dashboard
2. Watch agent stream reasoning line by line:
   - calls `get_pod_status` → sees CrashLoopBackOff
   - calls `get_pod_events` → sees Back-off restarting
   - calls `get_pod_logs` → finds `APP_SECRET_KEY cannot be empty`
   - calls `describe_deployment` → confirms env var is empty string
   - explains root cause in plain English
3. Agent stops, waits for human approval

### Act 5 — Human in the Loop (~1 min)

Explain: *"AI found the problem but it doesn't deploy without my approval."*
Click **"Approve & Apply Fix"** on dashboard.
Watch pods restart, dashboard go green, audience app come back.

### Act 6 — The CTA (~3 min)

1. Click **"End Session"** in app admin panel (`/admin`)
2. Audience redirects to vote → connect screens
3. Show vote results on dashboard
4. Show YouTube/LinkedIn QR on projector
5. Close: *"Every step of building this is going on @nensi1107. Subscribe and build with me."*

---

## Useful Commands During Demo

```bash
# Watch pods live (show in terminal split)
kubectl get pods -n devops-demo -w

# See events (shows CrashLoopBackOff story)
kubectl get events -n devops-demo --sort-by='.lastTimestamp'

# Restore healthy app if needed
kubectl apply -f k8s/app-deployment.yaml

# Check agent logs
kubectl logs -f deployment/demo-agent -n devops-demo

# Force restart all pods
kubectl rollout restart deployment/demo-app -n devops-demo
```

---

## After the Event — Delete Everything

```bash
cd infra
bash teardown.sh
```

Or manually:

```bash
# 1. Delete cluster (removes nodes, VPC, security groups)
eksctl delete cluster --name devops-demo --region ap-south-1

# 2. Delete ECR repos
for repo in devops-demo-app devops-demo-agent devops-demo-dashboard; do
  aws ecr delete-repository --repository-name "$repo" --region ap-south-1 --force
done

# 3. Delete IAM roles
aws iam detach-role-policy --role-name github-actions-devops-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPowerUser
aws iam detach-role-policy --role-name github-actions-devops-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonEKSClusterPolicy
aws iam delete-role --role-name github-actions-devops-demo

aws iam detach-role-policy --role-name devops-demo-agent-role \
  --policy-arn arn:aws:iam::aws:policy/AmazonBedrockFullAccess
aws iam delete-role --role-name devops-demo-agent-role

# 4. Delete OIDC provider
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
aws iam delete-open-id-connect-provider \
  --open-id-connect-provider-arn \
  "arn:aws:iam::${ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
```

---

## AWS Cost Estimate

| Resource | Duration | Cost |
|---|---|---|
| EKS cluster (t3.medium x2) | ~8 hours | ~$1.60 |
| ECR storage | 1 day | ~$0.10 |
| Bedrock (Claude claude-sonnet-4-5, ~5 invocations) | — | ~$0.05 |
| **Total** | | **~$2** |

---

## Connect

- YouTube: [youtube.com/@nensi1107](https://youtube.com/@nensi1107)
- LinkedIn: [linkedin.com/in/nensi-ravaliya](https://linkedin.com/in/nensi-ravaliya)
