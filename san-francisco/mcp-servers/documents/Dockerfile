# syntax=docker/dockerfile:1
# The sf-docs MCP server. Build from the repository root:
#   docker build -f san-francisco/mcp-servers/documents/Dockerfile -t policyhuis-sf-docs .

FROM node:26.9.0-trixie-slim AS dependencies
RUN npm install --global corepack@0.36.0 && corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
COPY --parents */package.json */*/package.json */*/*/package.json ./
RUN cp yarn.lock /tmp/yarn.lock \
  && yarn workspaces focus @policyhuis/sf-docs-server --production \
  && cmp yarn.lock /tmp/yarn.lock

FROM node:26.9.0-trixie-slim
WORKDIR /app
COPY --from=dependencies /app ./
COPY shared/node-config/src shared/node-config/src
COPY san-francisco/mcp-servers/documents/src san-francisco/mcp-servers/documents/src
COPY san-francisco/mcp-servers/documents/config san-francisco/mcp-servers/documents/config
WORKDIR /app/san-francisco/mcp-servers/documents
USER node
CMD ["node", "src/main.ts"]
