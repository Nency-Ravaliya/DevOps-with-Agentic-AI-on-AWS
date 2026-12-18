"""
FastAPI app — exposes the Bedrock agent as an HTTP service.
The presenter dashboard calls these endpoints.
"""
import json
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from bedrock_agent import run_investigation, get_pending_fix
from k8s_tools import get_pod_status, apply_fix, list_all_resources, break_pod_deployment, restore_pod_deployment

app = FastAPI(title="DevOps AI Agent", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

NAMESPACE = os.getenv("K8S_NAMESPACE", "devops-demo")

# In-memory approved fix store (single-pod demo — no persistence needed)
_approved_fix: dict | None = None


class InvestigateRequest(BaseModel):
    deployment_name: str = "demo-app"
    gh_repo: str = "Nency-Ravaliya/DevOps-with-Agentic-AI-on-AWS"


class BreakRequest(BaseModel):
    deployment_name: str = "demo-app"


class ApproveRequest(BaseModel):
    deployment_name: str = "demo-app"


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/k8s-resources")
def k8s_resources():
    """
    Returns all relevant K8s resources in the namespace with health status.
    Dashboard polls this every 5s to build the resource grid.
    """
    return list_all_resources(NAMESPACE)


@app.post("/break-pod")
def break_pod(req: BreakRequest = BreakRequest()):
    """Break any deployment by patching to a non-existent image → ImagePullBackOff."""
    result = break_pod_deployment(NAMESPACE, req.deployment_name)
    return result


@app.get("/pod-status/{deployment_name}")
def pod_status(deployment_name: str):
    return get_pod_status(deployment_name)


@app.post("/investigate")
async def investigate(req: InvestigateRequest):
    """Stream the investigation as SSE. Dashboard renders each event live."""
    global _approved_fix
    _approved_fix = None  # Reset on new investigation

    async def event_stream():
        async for chunk in run_investigation(req.deployment_name, gh_repo=req.gh_repo):
            yield chunk
        yield 'data: {"event": "done"}\n\n'

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/restore-pod")
def restore_pod(req: BreakRequest = BreakRequest()):
    """Restore any deployment to the correct image."""
    return restore_pod_deployment(NAMESPACE, req.deployment_name)


@app.post("/approve-fix")
async def approve_fix_endpoint(req: ApproveRequest = ApproveRequest()):
    """Human approved the fix. Apply agent patch or restore image for the given deployment."""
    global _approved_fix

    async def event_stream():
        from bedrock_agent import get_pending_fix
        fix = get_pending_fix()
        if fix and fix.get("patch"):
            result = apply_fix(fix.get("deployment_name", req.deployment_name), fix.get("patch", {}))
        else:
            # Fallback: restore image to :latest
            result = restore_pod_deployment(NAMESPACE, req.deployment_name)
        if result.get("ok"):
            yield f'data: {json.dumps({"event": "answer", "text": f"✅ Fix applied to {req.deployment_name}! Pod is recovering..."})}\n\n'
        else:
            yield f'data: {json.dumps({"event": "error", "message": result.get("error", "Unknown error")})}\n\n'
        yield 'data: {"event": "done"}\n\n'

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
