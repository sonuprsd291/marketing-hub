FROM node:22-alpine
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
# Apply DB migrations with the project migrator (same one the VPS compose uses), then start
CMD ["sh", "-c", "node scripts/migrate.mjs && npx next start -p ${PORT}"]
