FROM node:26.15.0-alpine3.24@sha256:5ad993aa6dbdfde1ee44f2e9d3cfba127e9985815965d4269b7ade77b54a8392 AS base
WORKDIR /bot

FROM base AS dependencies
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production TZ=Asia/Taipei
# Refresh these exact Alpine security fixes alongside the base digest.
RUN apk add --no-cache --no-scripts --upgrade \
    busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 ssl_client=1.37.0-r32 \
    libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 zlib=1.4-r0
# The bot has no runtime package manager or build step.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && mkdir -p src/data && chown node:node src/data
COPY --from=dependencies /bot/node_modules ./node_modules
COPY package.json License ./
COPY src/ ./src/
ARG REVISION=local
ARG VERSION=local
ENV YINLA_REVISION=$REVISION
LABEL org.opencontainers.image.revision=$REVISION org.opencontainers.image.version=$VERSION
USER node
RUN node -e 'if (process.argv[1] !== "local" && require("./package.json").version !== process.argv[1]) process.exit(1)' "$VERSION" \
    && node src/preflight.js
CMD ["node", "src/index.js"]
