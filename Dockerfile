FROM node:24-slim

WORKDIR /app

# Copy workspace manifests first for clean Docker layer caching
COPY package.json package-lock.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/geometry/package.json ./packages/geometry/
COPY packages/core/package.json ./packages/core/
COPY packages/ui/package.json ./packages/ui/
COPY packages/modules/labels/package.json ./packages/modules/labels/
COPY packages/modules/spare-parts/package.json ./packages/modules/spare-parts/
COPY apps/api/package.json ./apps/api/
COPY apps/worker/package.json ./apps/worker/
COPY apps/web/package.json ./apps/web/

RUN npm ci --no-audit --no-fund

# Copy source code and build production web bundle
COPY . .
RUN npm run build
RUN install -m 755 docker/entrypoint.sh /usr/local/bin/forge-entrypoint

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3081
ENV FORGE_DB_PATH=/data/funkonext-forge.sqlite
ENV FORGE_STORAGE_DIR=/data/private-store
# Keeps V8 from holding on to unused heap, so the API fits into a 512 MB instance
ENV NODE_OPTIONS="--max-old-space-size=256 --max-semi-space-size=8"

# Translates the TypeScript sources once while building. Otherwise every new container does it again before it can answer.
RUN HOME=/home/node setpriv --reuid=node --regid=node --init-groups \
  node --import tsx -e "await import('./apps/api/src/app.ts'); process.exit(0)"

VOLUME ["/data"]
EXPOSE 3081

# Begins as root only to hand over the data folder, the server itself runs as the user "node"
ENTRYPOINT ["forge-entrypoint"]
# One process instead of npx -> tsx -> node: saves memory and delivers SIGTERM straight to the server
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
