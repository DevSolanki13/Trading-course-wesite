FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

COPY app ./app
COPY backend ./backend
COPY frontend ./frontend
COPY public ./public
COPY shared ./shared
COPY next-env.d.ts next.config.ts postcss.config.mjs proxy.ts tsconfig.json ./

ARG NEXT_PUBLIC_APP_URL
ARG PAYMENT_MODE=upi
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    PAYMENT_MODE=$PAYMENT_MODE \
    ALLOW_MOCK_PAYMENTS=false \
    ALLOW_TEST_PAYMENTS=false
RUN test -n "$NEXT_PUBLIC_APP_URL" && npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json .npmrc ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --include=optional --no-audit --no-fund && node -e 'require("sharp")'

COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/backend ./backend
COPY --from=build /app/public ./public
COPY --from=build /app/shared ./shared
COPY --from=build /app/next.config.ts ./

USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000", "--keepAliveTimeout", "65000"]
