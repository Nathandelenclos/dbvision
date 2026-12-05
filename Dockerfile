FROM node:26.10.0-trixie@sha256:9965105b7a4e201d7f07268402bb4971670592b46c9b9058cc643961199a1ab6 AS build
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
# Pruning leaves dev packages in the virtual store copied into the runtime.
RUN rm -rf node_modules \
    && pnpm install --prod --frozen-lockfile --ignore-scripts \
    && pnpm rebuild better-sqlite3

FROM node:26.10.0-trixie-slim@sha256:930557a230abacbc3f4fd9b8648abf8f4bee1e17cb72195dcdfb2f709bc85b33
WORKDIR /app
ENV NODE_ENV=production DBVISION_DATA_DIR=/data

RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && install -d -o node -g node -m 0700 /data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules/ ./node_modules/
COPY --from=build /app/dist/client/ ./dist/client/
COPY --from=build /app/src/server/ ./src/server/
COPY drizzle/ ./drizzle/

USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/api/health').then(r => { if (!r.ok) process.exitCode = 1 }).catch(() => { process.exitCode = 1 })"]
CMD ["node", "src/server/main.ts"]
