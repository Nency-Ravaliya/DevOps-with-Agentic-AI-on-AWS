"""
Kubernetes tool functions called by the Bedrock agent and FastAPI endpoints.
"""
import os
import json
import subprocess
from datetime import datetime, timezone
from kubernetes import client, config

NAMESPACE = os.getenv("K8S_NAMESPACE", "devops-demo")
REPO_ROOT = "/app"  # path inside the container where repo is mounted


def _load_k8s():
    try:
        config.load_incluster_config()
    except Exception:
        config.load_kube_config()


def _age(dt) -> str:
    if not dt:
        return "unknown"
    now = datetime.now(timezone.utc)
    diff = now - dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else now - dt
    m = int(diff.total_seconds() / 60)
    if m < 60:
        return f"{m}m"
    return f"{m // 60}h{m % 60}m"


def _dep_status(d) -> tuple[str, str]:
    desired = d.spec.replicas or 1
    ready = d.status.ready_replicas or 0
    if ready == 0:
        return "broken", f"0/{desired} replicas ready"
    if ready < desired:
        return "pending", f"{ready}/{desired} replicas ready"
    return "healthy", f"{ready}/{desired} replicas ready"


def list_all_resources(namespace: str) -> dict:
    """Return all K8s resources for the dashboard resource grid."""
    _load_k8s()
    v1 = client.CoreV1Api()
    apps_v1 = client.AppsV1Api()
    net_v1 = client.NetworkingV1Api()
    resources = []

    # Deployments
    for d in apps_v1.list_namespaced_deployment(namespace=namespace).items:
        status, detail = _dep_status(d)
        resources.append({
            "kind": "Deployment",
            "name": d.metadata.name,
            "status": status,
            "detail": detail,
            "replicas": f"{d.status.ready_replicas or 0}/{d.spec.replicas or 1}",
            "age": _age(d.metadata.creation_timestamp),
        })

    # Services
    for svc in v1.list_namespaced_service(namespace=namespace).items:
        resources.append({
            "kind": "Service",
            "name": svc.metadata.name,
            "status": "healthy",
            "detail": f"{svc.spec.type} · {svc.spec.cluster_ip}",
            "age": _age(svc.metadata.creation_timestamp),
        })

    # ConfigMaps (skip default kube ones)
    for cm in v1.list_namespaced_config_map(namespace=namespace).items:
        if cm.metadata.name.startswith("kube-"):
            continue
        resources.append({
            "kind": "ConfigMap",
            "name": cm.metadata.name,
            "status": "healthy",
            "detail": f"{len(cm.data or {})} keys",
            "age": _age(cm.metadata.creation_timestamp),
        })

    # Secrets (skip service-account tokens)
    for sec in v1.list_namespaced_secret(namespace=namespace).items:
        if sec.type in ("kubernetes.io/service-account-token", "kubernetes.io/dockerconfigjson"):
            continue
        resources.append({
            "kind": "Secret",
            "name": sec.metadata.name,
            "status": "healthy",
            "detail": f"{sec.type} · {len(sec.data or {})} keys",
            "age": _age(sec.metadata.creation_timestamp),
        })

    # Ingress
    try:
        for ing in net_v1.list_namespaced_ingress(namespace=namespace).items:
            rules = len(ing.spec.rules or [])
            resources.append({
                "kind": "Ingress",
                "name": ing.metadata.name,
                "status": "healthy",
                "detail": f"{rules} rule(s)",
                "age": _age(ing.metadata.creation_timestamp),
            })
    except Exception:
        pass

    # EndpointSlices (via labels)
    try:
        for ep in v1.list_namespaced_endpoints(namespace=namespace).items:
            addrs = sum(len(s.addresses or []) for s in (ep.subsets or []))
            resources.append({
                "kind": "Endpoints",
                "name": ep.metadata.name,
                "status": "healthy" if addrs > 0 else "broken",
                "detail": f"{addrs} addresses",
                "age": _age(ep.metadata.creation_timestamp),
            })
    except Exception:
        pass

    return {"resources": resources, "count": len(resources)}


def break_pod_deployment(namespace: str, deployment_name: str = "demo-app") -> dict:
    """Break any deployment by pointing to a non-existent image → ImagePullBackOff."""
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        dep = apps_v1.read_namespaced_deployment(name=deployment_name, namespace=namespace)
        current_image = dep.spec.template.spec.containers[0].image
        # Strip any previous broken tag so we don't double-nest it
        import re
        base_image = re.sub(r':broken.*$', '', current_image).replace(":latest", "")
        broken_image = f"{base_image}:broken-demo-{int(__import__('time').time())}"
        container_name = dep.spec.template.spec.containers[0].name
    except Exception:
        broken_image = f"999999999999.dkr.ecr.ap-south-1.amazonaws.com/{deployment_name}:broken"
        container_name = deployment_name

    patch = {
        "spec": {
            "strategy": {"type": "Recreate", "rollingUpdate": None},
            "template": {
                "spec": {
                    "containers": [{"name": container_name, "image": broken_image}]
                }
            }
        }
    }
    try:
        apps_v1.patch_namespaced_deployment(name=deployment_name, namespace=namespace, body=patch)
        return {"ok": True, "message": f"{deployment_name} patched → {broken_image} → ImagePullBackOff incoming"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def restore_pod_deployment(namespace: str, deployment_name: str = "demo-app") -> dict:
    """Restore any deployment to its :latest ECR image."""
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        dep = apps_v1.read_namespaced_deployment(name=deployment_name, namespace=namespace)
        current_image = dep.spec.template.spec.containers[0].image
        container_name = dep.spec.template.spec.containers[0].name
        # Restore: strip broken tag and use :latest
        import re
        base_image = re.sub(r':.*$', '', current_image)
        correct_image = f"{base_image}:latest"
    except Exception:
        correct_image = f"996471697875.dkr.ecr.ap-south-1.amazonaws.com/devops-{deployment_name}:latest"
        container_name = deployment_name

    patch = {
        "spec": {
            "strategy": {"type": "RollingUpdate", "rollingUpdate": {"maxSurge": 1, "maxUnavailable": 0}},
            "template": {
                "spec": {
                    "containers": [{"name": container_name, "image": correct_image}]
                }
            }
        }
    }
    try:
        apps_v1.patch_namespaced_deployment(name=deployment_name, namespace=namespace, body=patch)
        return {"ok": True, "message": f"{deployment_name} restored → {correct_image}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def get_pod_status(deployment_name: str) -> dict:
    _load_k8s()
    v1 = client.CoreV1Api()
    pods = v1.list_namespaced_pod(namespace=NAMESPACE, label_selector=f"app={deployment_name}")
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
                    "name": cs.name, "ready": cs.ready,
                    "restart_count": cs.restart_count, "state": state,
                })
        result.append({
            "name": pod.metadata.name,
            "phase": pod.status.phase,
            "conditions": [{"type": c.type, "status": c.status} for c in (pod.status.conditions or [])],
            "container_statuses": container_statuses,
        })
    return {"pods": result, "count": len(result)}


def get_pod_logs(pod_name: str, lines: int = 50) -> dict:
    _load_k8s()
    v1 = client.CoreV1Api()
    try:
        logs = v1.read_namespaced_pod_log(name=pod_name, namespace=NAMESPACE, tail_lines=lines, timestamps=True)
        return {"pod": pod_name, "logs": logs}
    except Exception:
        try:
            logs = v1.read_namespaced_pod_log(name=pod_name, namespace=NAMESPACE, tail_lines=lines, previous=True, timestamps=True)
            return {"pod": pod_name, "logs": logs, "note": "previous container (pod restarted)"}
        except Exception as e2:
            return {"pod": pod_name, "error": str(e2)}


def get_pod_events(deployment_name: str) -> dict:
    _load_k8s()
    v1 = client.CoreV1Api()
    events = v1.list_namespaced_event(namespace=NAMESPACE)
    relevant = [
        {"type": e.type, "reason": e.reason, "message": e.message,
         "count": e.count, "last_time": str(e.last_timestamp),
         "object": f"{e.involved_object.kind}/{e.involved_object.name}"}
        for e in events.items
        if e.involved_object.name and deployment_name in e.involved_object.name
    ]
    relevant.sort(key=lambda x: x.get("last_time", ""), reverse=True)
    return {"events": relevant[:20]}


def describe_deployment(deployment_name: str) -> dict:
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        d = apps_v1.read_namespaced_deployment(name=deployment_name, namespace=NAMESPACE)
        env_vars = []
        for container in (d.spec.template.spec.containers or []):
            for env in (container.env or []):
                env_vars.append({
                    "name": env.name,
                    "value": env.value if env.value is not None else "[from secret/configmap]",
                    "source": "secretKeyRef" if env.value_from and env.value_from.secret_key_ref else
                              "configMapKeyRef" if env.value_from and env.value_from.config_map_key_ref else "direct",
                })
        return {
            "name": d.metadata.name,
            "desired_replicas": d.spec.replicas,
            "ready_replicas": d.status.ready_replicas or 0,
            "env_vars": env_vars,
            "image": d.spec.template.spec.containers[0].image if d.spec.template.spec.containers else "unknown",
            "conditions": [{"type": c.type, "status": c.status, "reason": c.reason, "message": c.message}
                           for c in (d.status.conditions or [])],
        }
    except Exception as e:
        return {"error": str(e)}


def apply_fix(deployment_name: str, patch: dict) -> dict:
    _load_k8s()
    apps_v1 = client.AppsV1Api()
    try:
        result = apps_v1.patch_namespaced_deployment(name=deployment_name, namespace=NAMESPACE, body=patch)
        return {"ok": True, "deployment": result.metadata.name, "message": f"Patch applied. Pod recovering..."}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def create_github_pr(gh_repo: str, branch: str, title: str, body: str, file_path: str, new_content: str) -> dict:
    """Create a GitHub PR with the drift fix using the GitHub CLI."""
    try:
        # Write the fixed file
        import tempfile, base64
        result = subprocess.run(
            ["gh", "api", f"repos/{gh_repo}/contents/{file_path}",
             "--jq", ".sha"],
            capture_output=True, text=True, timeout=10
        )
        sha = result.stdout.strip()

        encoded = base64.b64encode(new_content.encode()).decode()
        update = subprocess.run(
            ["gh", "api", f"repos/{gh_repo}/contents/{file_path}",
             "-X", "PUT",
             "-f", f"message=fix: {title}",
             "-f", f"content={encoded}",
             "-f", f"sha={sha}",
             "-f", f"branch={branch}"],
            capture_output=True, text=True, timeout=15
        )

        pr = subprocess.run(
            ["gh", "pr", "create",
             "--repo", gh_repo,
             "--head", branch,
             "--base", "main",
             "--title", title,
             "--body", body],
            capture_output=True, text=True, timeout=15
        )
        pr_url = pr.stdout.strip()
        return {"ok": True, "pr_url": pr_url}
    except Exception as e:
        return {"ok": False, "error": str(e)}


# ── Tool definitions for Bedrock Converse API ─────────────────────
TOOL_DEFINITIONS = [
    {"toolSpec": {
        "name": "get_pod_status",
        "description": "List all pods for a Kubernetes deployment and their current status, restart counts, and container states.",
        "inputSchema": {"json": {"type": "object", "properties": {
            "deployment_name": {"type": "string"}}, "required": ["deployment_name"]}},
    }},
    {"toolSpec": {
        "name": "get_pod_logs",
        "description": "Fetch the last N log lines from a pod. Use for CrashLoopBackOff or startup errors. Try previous=true if pod is restarting.",
        "inputSchema": {"json": {"type": "object", "properties": {
            "pod_name": {"type": "string"},
            "lines": {"type": "integer", "default": 50}}, "required": ["pod_name"]}},
    }},
    {"toolSpec": {
        "name": "get_pod_events",
        "description": "Get Kubernetes events for a deployment — shows OOMKilled, BackOff, ImagePullErr etc.",
        "inputSchema": {"json": {"type": "object", "properties": {
            "deployment_name": {"type": "string"}}, "required": ["deployment_name"]}},
    }},
    {"toolSpec": {
        "name": "describe_deployment",
        "description": "Get the full deployment spec: replicas, environment variables, image, conditions. Essential for diagnosing misconfigurations.",
        "inputSchema": {"json": {"type": "object", "properties": {
            "deployment_name": {"type": "string"}}, "required": ["deployment_name"]}},
    }},
    {"toolSpec": {
        "name": "apply_fix",
        "description": "Apply a JSON patch to a Kubernetes deployment to fix an issue. ONLY call this AFTER the human has approved the fix.",
        "inputSchema": {"json": {"type": "object", "properties": {
            "deployment_name": {"type": "string"},
            "patch": {"type": "object", "description": "Strategic merge patch"}},
            "required": ["deployment_name", "patch"]}},
    }},
]

TOOL_DISPATCH = {
    "get_pod_status":    lambda inp: get_pod_status(inp["deployment_name"]),
    "get_pod_logs":      lambda inp: get_pod_logs(inp["pod_name"], inp.get("lines", 50)),
    "get_pod_events":    lambda inp: get_pod_events(inp["deployment_name"]),
    "describe_deployment": lambda inp: describe_deployment(inp["deployment_name"]),
    "apply_fix":         lambda inp: apply_fix(inp["deployment_name"], inp["patch"]),
}
