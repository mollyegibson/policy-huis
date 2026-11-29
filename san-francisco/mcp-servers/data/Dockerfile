# syntax=docker/dockerfile:1
# The sf-data MCP server. Build from the repository root:
#   docker build -f san-francisco/mcp-servers/data/Dockerfile -t policyhuis-sf-data .

FROM node:26.9.0-trixie-slim AS dependencies
RUN npm install --global corepack@0.36.0 && corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
COPY --parents */package.json */*/package.json */*/*/package.json ./
RUN cp yarn.lock /tmp/yarn.lock \
  && yarn workspaces focus @policyhuis/sf-data-server --production \
  && cmp yarn.lock /tmp/yarn.lock

FROM node:26.9.0-trixie-slim
WORKDIR /app
COPY --from=dependencies /app ./
COPY shared/node-config/src shared/node-config/src
COPY san-francisco/mcp-servers/data/src san-francisco/mcp-servers/data/src
WORKDIR /app/san-francisco/mcp-servers/data
USER node
CMD ["node", "src/main.ts"]
