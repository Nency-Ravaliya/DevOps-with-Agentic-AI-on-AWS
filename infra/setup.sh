#!/bin/bash
# ============================================================
# DevOps with Agentic AI on AWS — FULL SETUP SCRIPT
# Run this ONCE. It does everything end to end.
#
# Prerequisites (install these first):
#   brew install awscli eksctl kubectl helm
#   aws configure   (set region: ap-south-1)
#
# Your IAM user needs these policies (attach in IAM console):
#   AmazonEKSClusterPolicy
#   AmazonEKSWorkerNodePolicy
#   AmazonEC2FullAccess
#   AWSCloudFormationFullAccess
#   IAMFullAccess
#   ElasticLoadBalancingFullAccess
#   AmazonEC2ContainerRegistryFullAccess
#   AmazonBedrockFullAccess
#   AutoScalingFullAccess
# ============================================================
set -euo pipefail

# ── CONFIG (change these if needed) ───────────────────────
CLUSTER_NAME="devops-demo"
REGION="ap-south-1"
NODE_TYPE="t3.medium"
NODE_COUNT=2
NAMESPACE="devops-demo"
GITHUB_ORG="Nency-Ravaliya"
GITHUB_REPO="DevOps-with-Agentic-AI-on-AWS"
ROLE_NAME="github-actions-devops-demo"
OIDC_PROVIDER="token.actions.githubusercontent.com"
# ──────────────────────────────────────────────────────────

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
ECR_REGISTRY="${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com"

echo ""
echo "════════════════════════════════════════════════════"
echo "  DevOps with Agentic AI on AWS — Setup"
echo "  Account: $ACCOUNT_ID | Region: $REGION"
echo "════════════════════════════════════════════════════"
echo ""

# ── STEP 1: EKS CLUSTER ───────────────────────────────────
echo "⏳ [1/8] Creating EKS cluster + node group (~15 min)..."
eksctl create cluster \
  --name "$CLUSTER_NAME" \
  --region "$REGION" \
  --nodegroup-name standard-nodes \
  --node-type "$NODE_TYPE" \
  --nodes "$NODE_COUNT" \
  --nodes-min 1 \
  --nodes-max 3 \
  --managed \
  --with-oidc
echo "✅ [1/8] EKS cluster + nodes ready"

# ── STEP 2: KUBECONFIG ────────────────────────────────────
echo ""
echo "⏳ [2/8] Configuring kubectl..."
aws eks update-kubeconfig --region "$REGION" --name "$CLUSTER_NAME"
kubectl get nodes
echo "✅ [2/8] kubectl connected"

# ── STEP 3: NAMESPACE ─────────────────────────────────────
echo ""
echo "⏳ [3/8] Creating Kubernetes namespace..."
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -
echo "✅ [3/8] Namespace $NAMESPACE ready"

# ── STEP 4: ECR REPOSITORIES ──────────────────────────────
echo ""
echo "⏳ [4/8] Creating ECR repositories..."
for repo in "devops-demo-app" "devops-demo-agent" "devops-demo-dashboard"; do
  aws ecr describe-repositories --repository-names "$repo" --region "$REGION" 2>/dev/null \
    && echo "   ↳ $repo already exists" \
    || aws ecr create-repository --repository-name "$repo" --region "$REGION" --output text
  echo "   ✅ $repo"
done
echo "✅ [4/8] ECR repos ready: $ECR_REGISTRY"

# ── STEP 5: GITHUB ACTIONS OIDC ROLE ──────────────────────
echo ""
echo "⏳ [5/8] Setting up GitHub Actions OIDC auth..."

# Create OIDC provider
aws iam create-open-id-connect-provider \
  --url "https://token.actions.githubusercontent.com" \
  --client-id-list "sts.amazonaws.com" \
  --thumbprint-list "6938fd4d98bab03faadb97b34396831e3780aea1" 2>/dev/null \
  || echo "   ↳ OIDC provider already exists"

# Trust policy
cat > /tmp/github-trust.json << EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::${ACCOUNT_ID}:oidc-provider/${OIDC_PROVIDER}"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringLike": {
        "${OIDC_PROVIDER}:sub": "repo:${GITHUB_ORG}/${GITHUB_REPO}:*"
      },
      "StringEquals": {
        "${OIDC_PROVIDER}:aud": "sts.amazonaws.com"
      }
    }
  }]
}
EOF

# Create or update role
aws iam get-role --role-name "$ROLE_NAME" 2>/dev/null \
  && (aws iam update-assume-role-policy --role-name "$ROLE_NAME" \
      --policy-document file:///tmp/github-trust.json \
      && echo "   ↳ Role trust policy updated") \
  || (aws iam create-role --role-name "$ROLE_NAME" \
      --assume-role-policy-document file:///tmp/github-trust.json \
      && echo "   ↳ Role created")

# Attach policies
aws iam attach-role-policy --role-name "$ROLE_NAME" \
  --policy-arn arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPowerUser 2>/dev/null || true
aws iam attach-role-policy --role-name "$ROLE_NAME" \
  --policy-arn arn:aws:iam::aws:policy/AmazonEKSClusterPolicy 2>/dev/null || true

# Map role to EKS cluster admin
eksctl create iamidentitymapping \
  --cluster "$CLUSTER_NAME" \
  --region "$REGION" \
  --arn "arn:aws:iam::${ACCOUNT_ID}:role/${ROLE_NAME}" \
  --group system:masters \
  --username github-actions

echo "✅ [5/8] GitHub Actions OIDC role ready"

# ── STEP 6: BEDROCK AGENT IAM ROLE ────────────────────────
echo ""
echo "⏳ [6/8] Creating Bedrock agent IAM role..."

AGENT_ROLE_NAME="devops-demo-agent-role"
cat > /tmp/agent-trust.json << EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Service": "ec2.amazonaws.com" },
    "Action": "sts:AssumeRole"
  }]
}
EOF

aws iam get-role --role-name "$AGENT_ROLE_NAME" 2>/dev/null \
  || aws iam create-role \
      --role-name "$AGENT_ROLE_NAME" \
      --assume-role-policy-document file:///tmp/agent-trust.json

aws iam attach-role-policy --role-name "$AGENT_ROLE_NAME" \
  --policy-arn arn:aws:iam::aws:policy/AmazonBedrockFullAccess 2>/dev/null || true
echo "✅ [6/8] Bedrock agent role ready"

# ── STEP 7: KUBERNETES SECRET ──────────────────────────────
echo ""
echo "⏳ [7/8] Creating Kubernetes app secret..."
kubectl create secret generic demo-app-secrets \
  --namespace "$NAMESPACE" \
  --from-literal=APP_SECRET_KEY="$(openssl rand -hex 32)" \
  --dry-run=client -o yaml | kubectl apply -f -
echo "✅ [7/8] Secret ready"

# ── STEP 8: VERIFY EVERYTHING ─────────────────────────────
echo ""
echo "⏳ [8/8] Final verification..."
kubectl get nodes
kubectl get namespace "$NAMESPACE"
kubectl get secret demo-app-secrets -n "$NAMESPACE"
aws ecr describe-repositories --region "$REGION" \
  --query 'repositories[?contains(repositoryName, `devops-demo`)].repositoryName' \
  --output table
echo "✅ [8/8] Verification done"

# ── PRINT GITHUB SECRETS ───────────────────────────────────
ROLE_ARN="arn:aws:iam::${ACCOUNT_ID}:role/${ROLE_NAME}"
echo ""
echo "════════════════════════════════════════════════════"
echo "✅ SETUP COMPLETE!"
echo ""
echo "📋 ADD THESE 4 SECRETS TO GITHUB:"
echo "   github.com/${GITHUB_ORG}/${GITHUB_REPO}"
echo "   → Settings → Secrets and variables → Actions"
echo ""
echo "   AWS_ROLE_ARN   = ${ROLE_ARN}"
echo "   AWS_REGION     = ${REGION}"
echo "   ECR_REGISTRY   = ${ECR_REGISTRY}"
echo "   EKS_CLUSTER    = ${CLUSTER_NAME}"
echo ""
echo "📋 THEN ENABLE BEDROCK:"
echo "   AWS Console → Bedrock → Model access → ap-south-1"
echo "   Enable: Claude claude-sonnet-4-5 (Anthropic)"
echo ""
echo "📋 THEN FIRST PUSH:"
echo "   git add . && git commit -m 'feat: DevOps Live Rajkot 2026' && git push"
echo "════════════════════════════════════════════════════"
