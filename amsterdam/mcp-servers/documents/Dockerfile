# syntax=docker/dockerfile:1
# The ams-docs MCP server. Build from the repository root:
#   docker build -f amsterdam/mcp-servers/documents/Dockerfile -t policyhuis-ams-docs .

FROM node:26.9.0-trixie-slim AS dependencies
RUN npm install --global corepack@0.36.0 && corepack enable
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
COPY --parents */package.json */*/package.json */*/*/package.json ./
RUN cp yarn.lock /tmp/yarn.lock \
  && yarn workspaces focus @policyhuis/ams-docs-server --production \
  && cmp yarn.lock /tmp/yarn.lock

FROM node:26.9.0-trixie-slim
WORKDIR /app
COPY --from=dependencies /app ./
COPY shared/node-config/src shared/node-config/src
COPY amsterdam/mcp-servers/documents/src amsterdam/mcp-servers/documents/src
COPY amsterdam/mcp-servers/documents/config amsterdam/mcp-servers/documents/config
WORKDIR /app/amsterdam/mcp-servers/documents
USER node
CMD ["node", "src/main.ts"]
