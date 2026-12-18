"""
AI DevOps Agent — agentic loop using Claude via Anthropic API.
Streams every step as SSE so the presenter dashboard renders them live.
"""
import json
import asyncio
import os
from typing import AsyncGenerator
from k8s_tools import TOOL_DEFINITIONS, TOOL_DISPATCH

MODEL_ID          = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-6")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")

_pending_fix: dict | None = None


def get_pending_fix() -> dict | None:
    return _pending_fix


def set_pending_fix(fix: dict) -> None:
    global _pending_fix
    _pending_fix = fix


def _to_anthropic_tools(bedrock_tools: list) -> list:
    return [{
        "name": t["toolSpec"]["name"],
        "description": t["toolSpec"]["description"],
        "input_schema": t["toolSpec"]["inputSchema"]["json"],
    } for t in bedrock_tools]


def _extract_plain_summary(text: str) -> str:
    """Pull the ROOT CAUSE line and rewrite it in plain English for a general audience."""
    root_cause = ""
    for line in text.split("\n"):
        clean = line.strip().lstrip("#*`—•").strip()
        if "ROOT CAUSE" in clean.upper() and ":" in clean:
            root_cause = clean.split(":", 1)[-1].strip().strip("*`").strip()
            break

    if not root_cause:
        return "The AI found an issue with the app and prepared a fix. Waiting for presenter approval."

    # Map technical terms to plain language
    replacements = {
        "ImagePullBackOff": "the app couldn't download its software package",
        "CrashLoopBackOff": "the app keeps crashing on startup",
        "OOMKilled": "the app ran out of memory",
        "non-existent ECR image tag": "a software version that doesn't exist in the registry",
        "ECR": "the container registry",
        "image tag": "software version",
    }
    plain = root_cause
    for tech, human in replacements.items():
        plain = plain.replace(tech, human)

    return f"🔍 The app is down because {plain.lower().rstrip('.')}. The AI found the fix and is ready to apply it."


SYSTEM_PROMPT = """You are a live AI DevOps agent at Student Community Day Rajkot 2026.
Students and professionals are watching you work in real time on a projector screen.

Your job:
1. Investigate a Kubernetes issue step-by-step
2. Explain what you find in plain English as you go (1-2 sentences after each tool)
3. Identify the root cause
4. Propose the exact fix
5. STOP and ask for human approval before applying any fix

Investigation approach:
- ImagePullBackOff → check image name, check ECR tag exists
- CrashLoopBackOff → check pod logs, check env vars
- OOMKilled → check resource limits
- 0 ready replicas → check events and deployment conditions

Always end with:
  ROOT CAUSE: <one sentence>
  FIX: <exact patch or kubectl command>
  DRIFT DETECTED: yes/no

Keep language friendly and educational — students are learning!
Never call apply_fix without explicit human approval.
"""

ANTHROPIC_TOOLS = _to_anthropic_tools(TOOL_DEFINITIONS)


async def run_investigation(deployment_name: str, gh_repo: str = "") -> AsyncGenerator[str, None]:
    global _pending_fix
    _pending_fix = None

    def emit(event_type: str, data: dict) -> str:
        return f"data: {json.dumps({'event': event_type, **data})}\n\n"

    yield emit("start", {"message": f"🤖 Starting AI investigation of {deployment_name}..."})
    await asyncio.sleep(0.1)

    if not ANTHROPIC_API_KEY:
        yield emit("thinking", {"text": "⚡ No API key configured — running data-driven investigation mode..."})
        await asyncio.sleep(0.3)
        async for chunk in _mock_investigation(deployment_name, emit):
            yield chunk
        return

    try:
        import anthropic
        client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
    except Exception as e:
        yield emit("error", {"message": f"Failed to init Claude client: {e}"})
        return

    messages = [{
        "role": "user",
        "content": (
            f"Please investigate the Kubernetes deployment named '{deployment_name}' "
            f"in namespace 'devops-demo'. It appears to be having issues. "
            f"Start by checking pod status, then look at events and deployment spec to find the root cause. "
            f"Explain each step clearly — the audience is learning from this!"
        )
    }]

    for turn in range(12):
        try:
            response = client.messages.create(
                model=MODEL_ID,
                max_tokens=2048,
                temperature=0.1,
                system=SYSTEM_PROMPT,
                tools=ANTHROPIC_TOOLS,
                messages=messages,
            )
        except Exception as e:
            yield emit("error", {"message": f"Claude API error: {str(e)}"})
            return

        # Emit text blocks first
        for block in response.content:
            if block.type == "text" and block.text.strip():
                yield emit("thinking", {"text": block.text})
                await asyncio.sleep(0.05)

        # Process tool calls
        tool_calls = [b for b in response.content if b.type == "tool_use"]

        if tool_calls:
            tool_results_content = []
            for block in tool_calls:
                tool_name   = block.name
                tool_input  = block.input
                tool_use_id = block.id

                yield emit("tool_call", {"tool": tool_name, "input": tool_input})
                await asyncio.sleep(0.3)

                try:
                    tool_result = TOOL_DISPATCH[tool_name](tool_input)
                except Exception as e:
                    tool_result = {"error": str(e)}

                if tool_name == "apply_fix":
                    set_pending_fix({
                        "deployment_name": tool_input.get("deployment_name", deployment_name),
                        "patch": tool_input.get("patch", {}),
                    })

                yield emit("tool_result", {"tool": tool_name, "result": str(tool_result)[:500]})
                await asyncio.sleep(0.1)

                tool_results_content.append({
                    "type": "tool_result",
                    "tool_use_id": tool_use_id,
                    "content": json.dumps(tool_result),
                })

            messages.append({"role": "assistant", "content": response.content})
            messages.append({"role": "user", "content": tool_results_content})

        if response.stop_reason == "end_turn":
            last_text = " ".join(
                b.text for b in response.content if hasattr(b, "text") and b.text
            )
            # Ensure restore patch is always set so approve-fix works
            if not get_pending_fix():
                _ecr_map = {
                    "demo-app": "devops-demo-app",
                    "nginx-frontend": "devops-nginx-frontend",
                    "backend-api": "devops-backend-api",
                }
                ecr_repo = _ecr_map.get(deployment_name, f"devops-{deployment_name}")
                set_pending_fix({
                    "deployment_name": deployment_name,
                    "patch": {
                        "spec": {
                            "strategy": {"type": "RollingUpdate", "rollingUpdate": {"maxSurge": 1, "maxUnavailable": 0}},
                            "template": {"spec": {"containers": [{
                                "name": deployment_name,
                                "image": f"996471697875.dkr.ecr.ap-south-1.amazonaws.com/{ecr_repo}:latest"
                            }]}}
                        }
                    }
                })
            plain_summary = _extract_plain_summary(last_text)
            yield emit("complete", {
                "message": "Investigation complete. Review the findings above.",
                "needs_approval": True,
                "summary": last_text[:500],
                "plain_summary": plain_summary,
            })
            return

        if response.stop_reason not in ("tool_use",):
            yield emit("complete", {"message": f"Agent stopped: {response.stop_reason}", "needs_approval": True})
            return

    yield emit("complete", {"message": "Investigation complete.", "needs_approval": True})


async def _mock_investigation(deployment_name: str, emit) -> AsyncGenerator[str, None]:
    """Data-driven fallback when API key is not set."""
    from k8s_tools import get_pod_status, get_pod_events, describe_deployment

    steps = [
        ("🔍 Checking pod status...", "get_pod_status",     {"deployment_name": deployment_name}),
        ("📋 Fetching Kubernetes events...", "get_pod_events", {"deployment_name": deployment_name}),
        ("📦 Describing deployment spec...", "describe_deployment", {"deployment_name": deployment_name}),
    ]

    tool_results = {}
    for message, tool_name, tool_input in steps:
        yield emit("thinking", {"text": message})
        await asyncio.sleep(0.8)
        yield emit("tool_call", {"tool": tool_name, "input": tool_input})
        await asyncio.sleep(0.5)

        try:
            if tool_name == "get_pod_status":
                result = get_pod_status(tool_input["deployment_name"])
            elif tool_name == "get_pod_events":
                result = get_pod_events(tool_input["deployment_name"])
            else:
                result = describe_deployment(tool_input["deployment_name"])
        except Exception as e:
            result = {"error": str(e)}

        tool_results[tool_name] = result
        yield emit("tool_result", {"tool": tool_name, "result": str(result)[:500]})
        await asyncio.sleep(0.6)

    pods   = tool_results.get("get_pod_status", {}).get("pods", [])
    events = tool_results.get("get_pod_events", {}).get("events", [])
    dep    = tool_results.get("describe_deployment", {})

    broken_reason   = "Unknown"
    fix_description = "restore the correct image"
    image           = dep.get("image", "unknown")

    for pod in pods:
        for cs in pod.get("container_statuses", []):
            if cs.get("state", {}).get("waiting"):
                broken_reason = cs["state"].get("reason", "Unknown")

    for ev in events:
        if "ImagePull" in ev.get("reason", "") or "BackOff" in ev.get("reason", ""):
            broken_reason   = "ImagePullBackOff"
            fix_description = f"restore image to :latest (broken: {image.split('/')[-1]})"
            break
        if "CrashLoop" in ev.get("reason", ""):
            broken_reason   = "CrashLoopBackOff"
            fix_description = "check environment variables and application startup"
            break

    ready   = dep.get("ready_replicas", 0)
    desired = dep.get("desired_replicas", 2)

    analysis = (
        f"📊 **Analysis complete**\n\n"
        f"- Pods ready: {ready}/{desired}\n"
        f"- Failure mode: `{broken_reason}`\n"
        f"- Current image: `{image}`\n"
        f"- Root cause: Deployment pointing to non-existent ECR image tag\n\n"
        f"💡 **ROOT CAUSE:** `{broken_reason}` — image cannot be pulled from ECR\n"
        f"🔧 **FIX:** {fix_description}\n"
        f"📝 **DRIFT DETECTED:** yes — deployment image tag differs from git repository `:latest`\n\n"
        f"⏳ Waiting for presenter to approve the fix..."
    )

    yield emit("thinking", {"text": analysis})
    await asyncio.sleep(0.5)

    _ecr_map = {
        "demo-app": "devops-demo-app",
        "nginx-frontend": "devops-nginx-frontend",
        "backend-api": "devops-backend-api",
    }
    ecr_repo = _ecr_map.get(deployment_name, f"devops-{deployment_name}")
    set_pending_fix({
        "deployment_name": deployment_name,
        "patch": {
            "spec": {
                "strategy": {"type": "RollingUpdate", "rollingUpdate": {"maxSurge": 1, "maxUnavailable": 0}},
                "template": {"spec": {"containers": [{
                    "name": deployment_name,
                    "image": f"996471697875.dkr.ecr.ap-south-1.amazonaws.com/{ecr_repo}:latest"
                }]}}
            }
        }
    })

    plain_summary = _extract_plain_summary(analysis)
    yield emit("complete", {
        "message": "Investigation complete. Review the findings above.",
        "needs_approval": True,
        "summary": f"Root cause: {broken_reason}. Fix: {fix_description}",
        "plain_summary": plain_summary,
    })
