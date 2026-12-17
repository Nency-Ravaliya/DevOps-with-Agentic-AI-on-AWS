"""
FastAPI app — exposes the Bedrock agent as an HTTP service.
The monitoring dashboard calls these endpoints.
"""
import json
import asyncio
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from bedrock_agent import run_investigation

app = FastAPI(title="DevOps AI Agent", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tightened for prod; demo only
    allow_methods=["*"],
    allow_headers=["*"],
)


class InvestigateRequest(BaseModel):
    deployment_name: str = "demo-app"


class ApproveFixRequest(BaseModel):
    deployment_name: str
    patch: dict


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/investigate")
async def investigate(req: InvestigateRequest):
    """
    Stream the investigation as Server-Sent Events.
    Dashboard listens to this and renders each event live.
    """
    async def event_stream():
        async for chunk in run_investigation(req.deployment_name):
            yield chunk
        yield "data: {\"event\": \"done\"}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/approve-fix")
async def approve_fix(req: ApproveFixRequest):
    """
    Human pressed 'Approve Fix'. Run the agent again with the approved patch.
    Returns SSE stream of the apply operation.
    """
    async def event_stream():
        async for chunk in run_investigation(req.deployment_name, approved_fix=req.patch):
            yield chunk
        yield "data: {\"event\": \"done\"}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/pod-status/{deployment_name}")
def pod_status(deployment_name: str):
    """Quick status check used by the dashboard for the health panel."""
    from k8s_tools import get_pod_status
    return get_pod_status(deployment_name)
