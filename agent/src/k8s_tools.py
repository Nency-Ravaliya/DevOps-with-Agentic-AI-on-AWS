"""
Kubernetes tool functions called by the Bedrock agent.
Each function maps to a tool the LLM can invoke.
"""
import os
import json
from kubernetes import client, config

NAMESPACE = os.getenv("K8S_NAMESPACE", "devops-demo")


def _load_k8s():
    """Load kubeconfig — in-cluster when running on EKS, local otherwise."""
    try:
        config.load_incluster_config()
    except Exception:
        config.load_kube_config()


def get_pod_status(deployment_name: str) -> dict:
    """List all pods for a deployment and their status."""
    _load_k8s()
    v1 = client.CoreV1Api()
    pods = v1.list_namespaced_pod(
        namespace=NAMESPACE,
        label_selector=f"app={deployment_name}"
    )
    result = []
    for pod in pods.items:
        container_statuses = []
        if pod.status.container_statuses:
            for cs in pod.status.container_statuses:
                state = {}
                if cs.state.running:
                    state = {"running": True, "started_at": str(cs.state.running.started_at)}
                elif cs.state.waiting:
                    state = {"waiting": True, "reason": cs.state.waiting.reason, "message": cs.state.waiting.message}
                elif cs.state.terminated:
                    state = {"terminated": True, "exit_code": cs.state.terminated.exit_code, "reason": cs.state.terminated.reason}
                container_statuses.append({
                    "name": cs.name,
                    "ready": cs.ready,
                    "restart_count": cs.restart_count,
                    "state": state,
                })
        result.append({
            "name": pod.metadata.name,
            "phase": pod.status.phase,
            "conditions": [{"type": c.type, "status": c.status} for c in (pod.status.conditions or [])],
            "container_statuses": container_statuses,
        })
    return {"pods": result, "count": len(result)}


def get_pod_logs(pod_name: str, lines: int = 50) -> dict:
    """Fetch the last N lines of logs from a pod."""
    _load_k8s()
    v1 = client.CoreV1Api()
    try:
        logs = v1.read_namespaced_pod_log(
            name=pod_name,
            namespace=NAMESPACE,
            tail_lines=lines,
            timestamps=True,
        )
        return {"pod": pod_name, "logs": logs, "lines_requested": lines}
    except Exception as e:
        # Try previous container logs (useful for CrashLoopBackOff)
        try:
            logs = v1.read_namespaced_pod_log(
                name=pod_name,
                namespace=NAMESPACE,
                tail_lines=lines,
                previous=True,
                timestamps=True,
            )
            return {"pod": pod_name, "logs": logs, "note": "previous container logs (pod restarted)", "lines_requested": lines}
        except Exception as e2:
            return {"pod": pod_name, "error": str(e2)}


def get_pod_events(deployment_name: str) -> dict:
    """Get Kubernetes events for pods in a deployment."""
    _load_k8s()
    v1 = client.CoreV1Api()
    events = v1.list_namespaced_event(namespace=NAMESPACE)
    relevant = []
    for e in events.items:
        if e.involved_object.name and deployment_name in e.involved_object.name:
            relevant.append({
                "type":    e.type,
                "reason":  e.reason,
                "message": e.message,
                "count":   e.count,
                "last_time": str(e.last_timestamp),
                "object":  f"{e.involved_object.kind}/{e.involved_object.name}",
            })
    # Sort by most recent
    relevant.sort(key=lambda x: x.get("last_time", ""), reverse=True)
    return {"events": relevant[:20]}


def describe_deployment(deployment_name: str) -> dict:
    """Get deployment spec, replicas, and rollout status."""
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        d = apps_v1.read_namespaced_deployment(name=deployment_name, namespace=NAMESPACE)
        env_vars = []
        for container in (d.spec.template.spec.containers or []):
            for env in (container.env or []):
                env_vars.append({
                    "name": env.name,
                    "value": env.value if env.value else "[from secret/configmap]",
                    "source": "secretKeyRef" if env.value_from and env.value_from.secret_key_ref else
                              "configMapKeyRef" if env.value_from and env.value_from.config_map_key_ref else
                              "direct",
                })
        return {
            "name": d.metadata.name,
            "desired_replicas":   d.spec.replicas,
            "ready_replicas":     d.status.ready_replicas or 0,
            "available_replicas": d.status.available_replicas or 0,
            "conditions": [{"type": c.type, "status": c.status, "reason": c.reason, "message": c.message}
                           for c in (d.status.conditions or [])],
            "env_vars": env_vars,
            "image": d.spec.template.spec.containers[0].image if d.spec.template.spec.containers else "unknown",
        }
    except Exception as e:
        return {"error": str(e)}


def apply_fix(deployment_name: str, patch: dict) -> dict:
    """Apply a JSON patch to a deployment (requires human approval first)."""
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        result = apps_v1.patch_namespaced_deployment(
            name=deployment_name,
            namespace=NAMESPACE,
            body=patch,
        )
        return {
            "ok": True,
            "deployment": result.metadata.name,
            "message": f"Patch applied. Rollout started — watch `kubectl rollout status deployment/{deployment_name} -n {NAMESPACE}`",
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}


# Tool definitions for Bedrock converse API
TOOL_DEFINITIONS = [
    {
        "toolSpec": {
            "name": "get_pod_status",
            "description": "List all pods for a Kubernetes deployment and their current status, restart counts, and container states.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "deployment_name": {"type": "string", "description": "The deployment name, e.g. 'demo-app'"}
                    },
                    "required": ["deployment_name"],
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "get_pod_logs",
            "description": "Fetch the last N lines of logs from a specific pod. Use this to see startup errors or crash messages.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "pod_name":  {"type": "string", "description": "The full pod name, e.g. 'demo-app-7d9f4b-xkv2p'"},
                        "lines":     {"type": "integer", "description": "Number of log lines to fetch (default 50)", "default": 50},
                    },
                    "required": ["pod_name"],
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "get_pod_events",
            "description": "Get Kubernetes events for a deployment. Events show OOMKilled, BackOff, Pulling errors etc.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "deployment_name": {"type": "string", "description": "The deployment name"}
                    },
                    "required": ["deployment_name"],
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "describe_deployment",
            "description": "Get the full deployment spec including replicas, environment variables, image, and rollout conditions.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "deployment_name": {"type": "string", "description": "The deployment name"}
                    },
                    "required": ["deployment_name"],
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "apply_fix",
            "description": "Apply a JSON patch to a Kubernetes deployment to fix an issue. ONLY call this after the human has approved the fix.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "deployment_name": {"type": "string"},
                        "patch": {
                            "type": "object",
                            "description": "The Kubernetes patch object (strategic merge patch format)"
                        },
                    },
                    "required": ["deployment_name", "patch"],
                }
            },
        }
    },
]

TOOL_DISPATCH = {
    "get_pod_status":    lambda inp: get_pod_status(inp["deployment_name"]),
    "get_pod_logs":      lambda inp: get_pod_logs(inp["pod_name"], inp.get("lines", 50)),
    "get_pod_events":    lambda inp: get_pod_events(inp["deployment_name"]),
    "describe_deployment": lambda inp: describe_deployment(inp["deployment_name"]),
    "apply_fix":         lambda inp: apply_fix(inp["deployment_name"], inp["patch"]),
}
