"""
Bedrock AI agent — agentic loop using Claude via the Converse API.
Streams every step (tool call, tool result, reasoning) as SSE events
so the monitoring dashboard can display them live on the projector.
"""
import json
import asyncio
import boto3
import os
from typing import AsyncGenerator
from k8s_tools import TOOL_DEFINITIONS, TOOL_DISPATCH

AWS_REGION   = os.getenv("AWS_REGION", "ap-south-1")
MODEL_ID     = os.getenv("BEDROCK_MODEL_ID", "global.anthropic.claude-sonnet-4-5-20250929-v1:0")

SYSTEM_PROMPT = """You are a live DevOps AI agent at Student Community Day Rajkot 2026.
You are running in front of an audience of students and professionals.
Your job is to investigate a Kubernetes issue, explain what you find in plain English
(as if teaching someone), and recommend a fix. Be clear, educational, and step-by-step.

Rules:
- Call tools one at a time. Explain what you are doing BEFORE each tool call.
- After each tool result, narrate what you learned in 1-2 sentences.
- End your investigation with: root cause, suggested fix, and the exact kubectl/patch command.
- NEVER call apply_fix without explicit human approval — always stop and wait.
- Keep explanations friendly and educational — there are students watching.
"""


async def run_investigation(deployment_name: str, approved_fix: dict | None = None) -> AsyncGenerator[str, None]:
    """
    Agentic loop: runs until the agent either reaches a recommendation
    or (if approved_fix is provided) applies the fix.
    Yields SSE-formatted strings.
    """
    bedrock = boto3.client("bedrock-runtime", region_name=AWS_REGION)

    initial_message = f"""Please investigate the Kubernetes deployment named '{deployment_name}'
in namespace 'devops-demo'. It appears to be having issues.
Start by checking pod status, then look at logs and events to find the root cause.
Explain each step as you go — there are students watching!"""

    if approved_fix:
        initial_message = f"""The human has APPROVED the following fix for deployment '{deployment_name}'.
Please apply it now using the apply_fix tool:
{json.dumps(approved_fix, indent=2)}
Then confirm the fix was applied successfully."""

    messages = [{"role": "user", "content": [{"text": initial_message}]}]

    def emit(event_type: str, data: dict) -> str:
        return f"data: {json.dumps({'event': event_type, **data})}\n\n"

    yield emit("start", {"message": f"🤖 Starting investigation of {deployment_name}..."})
    await asyncio.sleep(0.1)

    max_turns = 10  # Safety limit for agentic loop

    for turn in range(max_turns):
        # Call Bedrock
        try:
            response = bedrock.converse(
                modelId=MODEL_ID,
                system=[{"text": SYSTEM_PROMPT}],
                messages=messages,
                toolConfig={"tools": TOOL_DEFINITIONS},
                inferenceConfig={"maxTokens": 2048, "temperature": 0.1},
            )
        except Exception as e:
            yield emit("error", {"message": f"Bedrock error: {str(e)}"})
            return

        stop_reason      = response["stopReason"]
        response_message = response["output"]["message"]
        messages.append(response_message)

        # Stream each content block
        for block in response_message.get("content", []):
            if "text" in block:
                yield emit("thinking", {"text": block["text"]})
                await asyncio.sleep(0.05)

            elif "toolUse" in block:
                tool_name  = block["toolUse"]["name"]
                tool_input = block["toolUse"]["input"]
                tool_use_id = block["toolUse"]["toolUseId"]

                yield emit("tool_call", {
                    "tool": tool_name,
                    "input": tool_input,
                    "message": f"[Tool: {tool_name}] → {json.dumps(tool_input)}"
                })
                await asyncio.sleep(0.3)

                # Execute the tool
                try:
                    tool_result = TOOL_DISPATCH[tool_name](tool_input)
                except Exception as e:
                    tool_result = {"error": str(e)}

                yield emit("tool_result", {
                    "tool": tool_name,
                    "result": tool_result,
                    "message": f"[Result: {tool_name}] → {json.dumps(tool_result)[:500]}..."
                })
                await asyncio.sleep(0.1)

                # Feed result back into conversation
                messages.append({
                    "role": "user",
                    "content": [{
                        "toolResult": {
                            "toolUseId": tool_use_id,
                            "content": [{"json": tool_result}],
                        }
                    }]
                })

        # Stop when model is done
        if stop_reason == "end_turn":
            yield emit("complete", {
                "message": "✅ Investigation complete.",
                "needs_approval": not bool(approved_fix),
            })
            return

        if stop_reason not in ("tool_use",):
            yield emit("complete", {"message": f"Agent stopped: {stop_reason}"})
            return

    yield emit("complete", {"message": "Max investigation turns reached."})
