FROM oven/bun:1.4.5 AS bun
FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./

FROM dependencies AS build
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src/ ./src/
COPY scripts/build-assets.ts ./scripts/
RUN bun run build

FROM dependencies AS production
RUN bun install --frozen-lockfile --production --ignore-scripts

# No Discord session, browser, network listener or host credential store.
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=production /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json LICENSE NOTICE ./
USER node
CMD ["node", "dist/cli.js", "stdio"]
