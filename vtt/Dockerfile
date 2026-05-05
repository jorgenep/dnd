# ── Build stage ───────────────────────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ── Runtime stage ─────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

# Non-root user for security
RUN addgroup -S vtt && adduser -S vtt -G vtt

# App source
COPY --chown=vtt:vtt server/    ./server/
COPY --chown=vtt:vtt public/    ./public/
COPY --chown=vtt:vtt package.json ./

# Production dependencies from build stage
COPY --from=deps --chown=vtt:vtt /app/node_modules ./node_modules

# Persistent data directories — mount these as volumes
RUN mkdir -p data/campaigns data/characters data/maps data/pdfs data/tokens data/sessions data/settings logs \
    && chown -R vtt:vtt data logs

USER vtt

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

# Healthcheck — confirms the HTTP server is responding
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/auth/me || exit 1

CMD ["node", "server/index.js"]
