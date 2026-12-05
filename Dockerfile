FROM node:26.14.0-trixie@sha256:7cac8c49096be811e6fd4b965ace0998580f863837b09ad882cc236c461ac48a AS build
WORKDIR /app

COPY .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN test "$(node -p 'process.versions.node.split(".")[0]')" = "$(cat .node-version)" \
    && npm install --global corepack@0.36.0 \
    && corepack enable pnpm
# Git hooks need a checkout.
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY index.html tsconfig.json vite.config.ts ./
COPY assets/ ./assets/
COPY src/ ./src/
RUN pnpm build
# `prune` and a plain `--prod` install keep the optional peers of better-auth (drizzle-kit, vitest, esbuild...).
RUN rm -rf node_modules \
    && pnpm install --prod --no-optional --frozen-lockfile --ignore-scripts \
    && pnpm rebuild better-sqlite3 \
    && ! ls node_modules/.pnpm | grep -E '^(@esbuild|@rolldown|esbuild|vite|vitest|drizzle-kit)[+@]'
# The SQLite sources and the prebuilt bindings of other platforms are not needed at runtime.
RUN cd node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3 \
    && rm -rf deps src \
    && find prebuilds -type f ! -name "*linux*-$(case "$(uname -m)" in x86_64) echo x64 ;; aarch64) echo arm64 ;; esac).node" -delete

FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389
WORKDIR /app
ENV NODE_ENV=production DBVISION_DATA_DIR=/data

RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /var/cache/apt \
    && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && install -d -o node -g node -m 0700 /data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules/ ./node_modules/
COPY --from=build /app/dist/client/ ./dist/client/
COPY --from=build /app/src/server/ ./src/server/
COPY --from=build /app/src/shared/ ./src/shared/
COPY drizzle/ ./drizzle/

USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/api/health').then(r => { if (!r.ok) process.exitCode = 1 }).catch(() => { process.exitCode = 1 })"]
CMD ["node", "src/server/main.ts"]
