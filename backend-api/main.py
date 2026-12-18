from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import os, time

app = FastAPI(title="backend-api", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

START_TIME = time.time()

@app.get("/health")
def health():
    return {"status": "ok", "service": "backend-api"}

@app.get("/api/status")
def status():
    return {
        "service": "backend-api",
        "namespace": os.getenv("K8S_NAMESPACE", "devops-demo"),
        "uptime_seconds": int(time.time() - START_TIME),
        "db_host": os.getenv("DB_HOST", "postgres-db"),
        "status": "healthy",
    }

@app.get("/api/info")
def info():
    return {
        "version": "1.0.0",
        "cluster": "devops-demo",
        "region": "ap-south-1",
        "event": "Student Community Day · Rajkot 2026",
    }
