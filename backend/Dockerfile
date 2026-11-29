# syntax=docker/dockerfile:1
# The backend: the question API and the agent loop. Build from the repository root:
#   docker build -f backend/Dockerfile -t policyhuis-backend .

FROM node:26.9.0-trixie-slim AS dependencies
RUN npm install --global corepack@0.36.0 && corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
COPY --parents */package.json */*/package.json */*/*/package.json ./
RUN cp yarn.lock /tmp/yarn.lock \
  && yarn workspaces focus @policyhuis/backend --production \
  && cmp yarn.lock /tmp/yarn.lock

FROM node:26.9.0-trixie-slim
WORKDIR /app
COPY --from=dependencies /app ./
COPY shared/node-config/src shared/node-config/src
COPY protocol/src protocol/src
COPY backend/src backend/src
COPY backend/config backend/config
COPY backend/drizzle backend/drizzle
COPY backend/prompts backend/prompts
WORKDIR /app/backend
USER node
CMD ["node", "src/main.ts"]
