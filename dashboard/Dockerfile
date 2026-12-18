# ── Stage 1: build ───────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Copy lockfile + manifest first so npm ci layer is cached
# when only source files change
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Copy source and build
COPY . .
RUN npm run build

# ── Stage 2: runtime (nginx) ─────────────────────────────────────────────────
FROM nginx:1.27-alpine AS runtime

# Remove default nginx page
RUN rm -rf /usr/share/nginx/html/*

# Copy Vite dist from builder
COPY --from=builder /app/dist /usr/share/nginx/html

# Custom nginx config: serve SPA, forward /api/* to agent service
COPY nginx.conf /etc/nginx/conf.d/default.conf

# nginx runs as root by default on port 80 inside the container;
# for K8s non-root policy, drop to uid 101 (nginx user in alpine image)
RUN chown -R nginx:nginx /usr/share/nginx/html \
    && chmod -R 755 /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost/index.html || exit 1

CMD ["nginx", "-g", "daemon off;"]
