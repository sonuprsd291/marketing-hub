FROM node:22-alpine
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY . .
# Fixed key from .env (see deploy/update.sh) keeps button/form action IDs the same across deploys,
# so a page left open during an update still works. Empty = Next picks a random one per build.
ARG NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=""
RUN NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY" npm run build
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
# Apply DB migrations with the project migrator (same one the VPS compose uses), then start
CMD ["sh", "-c", "node scripts/migrate.mjs && npx next start -p ${PORT}"]
