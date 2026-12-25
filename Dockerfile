FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --include=dev --workspace=api --workspace=@krikbuzz/shared --include-workspace-root
COPY packages/shared/ packages/shared/
COPY apps/api/ apps/api/
RUN npm run build -w @krikbuzz/shared && npm run build -w api
RUN npm ci --omit=dev --workspace=api --workspace=@krikbuzz/shared

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/apps/api ./apps/api
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
