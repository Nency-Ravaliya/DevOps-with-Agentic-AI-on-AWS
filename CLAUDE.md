# CLAUDE.md — Project Guide for DevOps with Agentic AI on AWS

## Project Overview
This repository explores DevOps practices combined with Agentic AI on AWS. It covers infrastructure automation, CI/CD pipelines, and AI-driven operational workflows on AWS services.

## Repository Structure
```
DevOps-with-Agentic-AI-on-AWS/
├── CLAUDE.md          # This file
├── README.md          # Project overview
└── (more dirs TBD)    # Infrastructure, pipelines, agents, etc.
```
# main rule

- always summerise what aprroach you took and what was the reasone behind that after each prompt execution 
- always explian in breif about the changes you are going to make in the existing files.
- if you are not sure about anyhting then ask me and dont make any assumptions.


## Common Commands
```bash
# AWS CLI — verify credentials before any resource operation
aws sts get-caller-identity

# Git
git status
git log --oneline -10
```

## Development Conventions
- **Branch strategy**: feature branches off `main`; PRs required before merging
- **Commit style**: conventional commits (`feat:`, `fix:`, `chore:`, `docs:`)
- **AWS regions**: default to `us-east-1` unless otherwise specified
- **IaC**: prefer AWS CDK or Terraform; avoid manual console changes
- **Secrets**: never commit credentials, `.env` files, or AWS keys

## AWS Guidelines
- Always use IAM roles with least-privilege policies
- Tag all resources with `Project: DevOps-Agentic-AI` and `Env: dev|staging|prod`
- Prefer serverless / managed services (Lambda, ECS Fargate, Step Functions) where practical
- Use AWS Secrets Manager or Parameter Store for all secrets

## Agentic AI Patterns
- Document agent prompts and system instructions in `agents/` directory
- Version control all agent configurations alongside infrastructure code
- Log agent decisions and tool calls for auditability

## What Claude Should NOT Do
- Never commit or print AWS credentials or secrets
- Never destroy production resources without explicit confirmation
- Never skip IAM boundary checks when writing policies
- Never push directly to `main`

## Code Style
- Python: follow PEP 8; use `ruff` for linting
- YAML/JSON: 2-space indent
- Shell scripts: `set -euo pipefail` at the top

## Notes for Future Sessions
- Project is in early setup; structure will evolve
- Owner: Nency-Ravaliya (ravaliyanensi@gmail.com)
