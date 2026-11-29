# syntax=docker/dockerfile:1
# The browser app, built and served by Caddy with /api proxied to the backend. Build from the repository root:
#   docker build -f browser-app/Dockerfile -t policyhuis-web .

FROM node:26.9.0-trixie-slim AS build
RUN npm install --global corepack@0.36.0 && corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml tsconfig.base.json ./
COPY --parents */package.json */*/package.json */*/*/package.json ./
RUN cp yarn.lock /tmp/yarn.lock \
  && yarn workspaces focus @policyhuis/browser-app \
  && cmp yarn.lock /tmp/yarn.lock
COPY protocol/src protocol/src
COPY browser-app/index.html browser-app/vite.config.ts browser-app/tsconfig.json browser-app/
COPY browser-app/src browser-app/src
RUN yarn workspace @policyhuis/browser-app build

FROM caddy:2.11.9-alpine
COPY browser-app/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/browser-app/dist /srv
USER nobody
