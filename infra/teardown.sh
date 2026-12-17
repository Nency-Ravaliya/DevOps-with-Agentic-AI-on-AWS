#!/bin/bash
# ============================================================
# DevOps with Agentic AI on AWS — FULL TEARDOWN SCRIPT
# Run this after the event to delete ALL AWS resources
# and stop paying for them.
# ============================================================
set -euo pipefail

CLUSTER_NAME="devops-demo"
REGION="ap-south-1"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
ROLE_NAME="github-actions-devops-demo"
AGENT_ROLE_NAME="devops-demo-agent-role"

echo ""
echo "⚠️  This will DELETE all resources for the devops-demo project."
echo "   EKS cluster, ECR repos, IAM roles, Kubernetes resources."
echo ""
read -p "Type 'yes' to confirm: " CONFIRM
if [ "$CONFIRM" != "yes" ]; then echo "Cancelled."; exit 0; fi

# ── 1. Delete EKS cluster (also removes node groups, VPC, SGs) ──
echo ""
echo "⏳ Deleting EKS cluster (~10 min)..."
eksctl delete cluster --name "$CLUSTER_NAME" --region "$REGION" || echo "Cluster not found, skipping"
echo "✅ EKS cluster deleted"

# ── 2. Delete ECR repos ───────────────────────────────────
echo ""
echo "⏳ Deleting ECR repositories..."
for repo in "devops-demo-app" "devops-demo-agent" "devops-demo-dashboard"; do
  aws ecr delete-repository --repository-name "$repo" --region "$REGION" --force 2>/dev/null \
    && echo "   ✅ Deleted $repo" \
    || echo "   ↳ $repo not found, skipping"
done

# ── 3. Detach and delete IAM roles ────────────────────────
echo ""
echo "⏳ Cleaning up IAM roles..."

for role in "$ROLE_NAME" "$AGENT_ROLE_NAME"; do
  # Detach all policies
  POLICIES=$(aws iam list-attached-role-policies --role-name "$role" \
    --query 'AttachedPolicies[*].PolicyArn' --output text 2>/dev/null || echo "")
  for arn in $POLICIES; do
    aws iam detach-role-policy --role-name "$role" --policy-arn "$arn" 2>/dev/null || true
  done
  aws iam delete-role --role-name "$role" 2>/dev/null \
    && echo "   ✅ Deleted role: $role" \
    || echo "   ↳ $role not found, skipping"
done

# ── 4. Delete OIDC provider ───────────────────────────────
echo ""
OIDC_ARN="arn:aws:iam::${ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
aws iam delete-open-id-connect-provider --open-id-connect-provider-arn "$OIDC_ARN" 2>/dev/null \
  && echo "✅ OIDC provider deleted" \
  || echo "↳ OIDC provider not found, skipping"

echo ""
echo "════════════════════════════════════════════════════"
echo "✅ TEARDOWN COMPLETE — all AWS resources deleted"
echo "   Final AWS bill for the event: ~\$2"
echo "════════════════════════════════════════════════════"
