# Deployment Plan

Draft, November 20, 2026. This plan hosts the whole stack (the browser app, the backend and the MCP servers) on one DigitalOcean Droplet, reached only through Cloudflare Tunnel, so the app answers questions when no team machine is running. Asking is limited to invited email addresses by Cloudflare Access; the evaluation dashboard is public. Ingestion stays on team machines.

## Decisions

Recorded November 20, 2026, by the San Francisco owner:

1. **Deploy everything that serves an answer:** the browser app, the backend and the MCP servers. Deploying only the browser app would leave it working only while a team machine runs the backend.
2. **The deployed app offers only `open_cloud`.** `frontier` is reached only by evaluation runs, from a backend on a team machine. The deployed backend holds no Anthropic key.
3. **Asking is limited to a list of email addresses** by [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/), with one-time PINs sent by email. The dashboard is public.
4. **Spending is capped at the provider:** the OpenRouter key the deployment uses has a $100 credit limit. Access and the backend's concurrency limit come before it; the cap is the backstop when they fail.
5. **The deployment and team machines share one `app` database.** Evaluation runs started on a team machine therefore appear on the deployed dashboard with no copying step.
6. **One Droplet runs everything, behind Cloudflare Tunnel,** rather than DigitalOcean App Platform (see [Why a Droplet](#why-a-droplet)).
7. **A new DigitalOcean account,** separate from any other project's.

This deployment gives up, for now, the MVP plan's claim that each MCP server runs on its own group's hardware (see [Hosting model](mvp-technical-plan.md#hosting-model)): every server runs on the one Droplet. The servers are still separate processes that share nothing but MCP, so moving one to another machine later means changing its URL in the server directory.

## Architecture

```mermaid
flowchart LR
    user["Invited user's browser"]
    public["Anyone's browser"]
    subgraph cf["Cloudflare"]
        access["Access<br/>(email PIN; dashboard bypassed)"]
        edge["Tunnel endpoint<br/>policyhuis.example"]
    end
    subgraph droplet["DigitalOcean Droplet (no inbound ports but SSH)"]
        cloudflared["cloudflared"]
        caddy["Caddy<br/>static app + /api proxy"]
        backend["backend :8080"]
        sfdata["sf-data :8081"]
        sfdocs["sf-docs :8082"]
        amsdata["ams-data :8083"]
        amsdocs["ams-docs :8084"]
    end
    subgraph neon["Neon"]
        app[("app")]
        dbs[("sf_data, sf_docs,<br/>ams_data, ams_docs")]
    end
    openrouter["OpenRouter<br/>(open_cloud, embeddings)"]

    user --> access
    public --> access
    access --> edge
    cloudflared -- outbound connection --> edge
    cloudflared --> caddy --> backend
    backend --> sfdata & sfdocs & amsdata & amsdocs
    backend --> app
    backend --> openrouter
    sfdocs & amsdocs --> openrouter
    sfdata & sfdocs & amsdata & amsdocs --> dbs
```

`policyhuis.example` stands for the domain, which is not yet chosen (see [Open questions](#open-questions)).

| Part | Runs as | Reachable from |
|---|---|---|
| `cloudflared` | Container; holds the tunnel token | Opens an outbound connection to Cloudflare; nothing connects to it |
| Caddy | Container; serves the browser app's `vite build` output and proxies `/api/*` to the backend | The Compose network only |
| Backend | Container from its own image, `policyhuis-backend` | The Compose network only |
| Each MCP server | Container from its own image, such as `policyhuis-sf-data` | The Compose network only |
| Ingestion | Not deployed; runs from team machines as now | — |

The browser app and the backend share one origin, so the app's relative `/api` calls work as they do under the Vite dev server: no CORS, and one Access application covers both.

## Why a Droplet

Compared November 20, 2026:

| | Droplet, Docker Compose and Cloudflare Tunnel | App Platform |
|---|---|---|
| Streaming answers | Through the tunnel, which the backend's keepalives were designed for (see [Streaming to the browser](agent-loop.md#streaming-to-the-browser)) | No documented behaviour for streamed responses; community reports of a [100-second limit](https://www.digitalocean.com/community/questions/how-to-resolve-the-100s-request-timeout-of-digital-ocean-s-app-is-there-a-way-to-increase-the-timeout-or-something-else) and of [responses buffered until they end](https://www.digitalocean.com/community/questions/how-to-disable-buffering-on-the-app-platform) |
| The MCP servers, which have no authentication | On the Compose network only | Internal routing between components is not described on the [limits page](https://docs.digitalocean.com/products/app-platform/details/limits/) |
| Cloudflare Access | The tunnel is the only way in, so Access cannot be bypassed | Every app also has a public `*.ondigitalocean.app` address that skips Access, so the backend would have to verify Access's token itself |
| Cost | One Droplet; [$12 a month for 2 GiB, $24 for 4 GiB](https://www.digitalocean.com/pricing/droplets) | [$5 a month per container at least](https://docs.digitalocean.com/products/app-platform/details/pricing), for six components |
| Upkeep | Operating system updates, Docker and the Droplet's firewall are ours | Managed |

The Droplet's size is chosen after measuring the containers' memory locally with `docker stats` while answering questions (see [Steps](#steps)).

## Access

One Access application covers the hostname, with an Allow policy listing the invited email addresses and the one-time PIN login method. The [free plan covers up to 50 users](https://www.cloudflare.com/plans/zero-trust-services/).

The dashboard needs no login. A second Access application on its paths has a Bypass policy: the dashboard page, the browser app's static assets it loads, and the dashboard's read endpoints, which the [Energy Estimates Plan](energy.md) defines. `POST /api/v1/questions` and `GET /api/v1/models` stay behind the Allow policy. Cloudflare documents that "the more specific rule takes precedence" for rules on a common root path; **(verify)** that this holds across two applications, as [Cloudflare's application paths documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/) describes, and test it before the hostname is shared: an unauthenticated `POST /api/v1/questions` must be redirected to the login page.

Anything automated that must ask the deployed backend, such as a later evaluation workflow, uses an [Access service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) under its own Service Auth policy, never a person's login.

The backend does not verify Access's signed header itself in this plan: the tunnel is its only route in. Verifying `Cf-Access-Jwt-Assertion` becomes necessary if the backend is ever exposed another way.

## Configuration

The backend's configuration is split by what each value varies with, following the rule "use the lowest layer that can express what the value varies with":

| Varies with | Where | Values |
|---|---|---|
| Nothing | `backend/config/agent.yaml`, `backend/config/servers.yaml` | Every model configuration's settings, the loop, tools, keepalive, trace and prompt settings; each server's name, label and tool prefix |
| The environment | `backend/config/development.yaml`, `backend/config/production.yaml` | The model configurations offered and the default; each server's URL and whether it is enabled |
| The machine, or secret | Environment variables (`backend/.env` locally) | Database URL, port, API keys, `NODE_ENV` |

There are two environments, `development` (a team machine) and `production` (the Droplet); there is no staging. **`NODE_ENV`**, read in `BackendConfig.ts`, selects the environment file. It has no default: unset or any other value fails at startup with a `ConfigFileError`, so a production container cannot quietly start with development's `localhost` server URLs. Each team member's `backend/.env` sets `NODE_ENV=development`, and `deploy/compose.yaml` sets `NODE_ENV=production` for the backend.

An environment file holds only what differs by environment, and nothing in it repeats `agent.yaml` or `servers.yaml`:

```yaml
# backend/config/production.yaml
model:
  offered: [open_cloud]
  default: open_cloud
servers:
  sf-data: { url: http://sf-data:8081/mcp }
  sf-docs: { url: http://sf-docs:8082/mcp }
  ams-data: { url: http://ams-data:8083/mcp, enabled: false }
  ams-docs: { url: http://ams-docs:8084/mcp, enabled: false }
```

`development.yaml` has the same shape, offering `[local, open_cloud, frontier]` with `localhost` URLs. The files are not merged as YAML. Each is decoded by its own schema, and the loader combines them, failing at startup with an error naming the file to fix when:

- an offered or default configuration has no entry under `agent.yaml`'s `configurations`;
- a server in `servers.yaml` has no entry in the environment file, or the environment file names a server `servers.yaml` does not list.

`model.offered`, `model.default` and each server's `url` and `enabled` move out of `agent.yaml` and `servers.yaml` into the environment files. `backend/test/Config.test.ts` loads both checked-in environments and checks that `production` offers no configuration other than `open_cloud`, so the deployed app cannot expose `frontier` through a configuration change alone.

Every image ships `backend/config/` whole, and `NODE_ENV` picks the file, so one image runs in either environment. Changing a production value is a pull request, an image build and a deploy; no deployment-only file overrides the repository.

The MCP servers have no values that differ by environment: their ports, database URLs and keys are already environment variables, and their `config/*.yaml` files hold the same values everywhere. The browser app needs none either, since it calls `/api` on its own origin.

Secrets come from one file on the Droplet, `/opt/policyhuis/.env`, owned by root and readable only by root, passed to each container with Compose's `env_file`. Each node's `.env`-first provider finds no `.env` inside its image and reads the environment (see `shared/node-config/src/DotEnv.ts`). Each container gets only the variables its node reads:

| Container | Variables |
|---|---|
| backend | `APP_DATABASE_URL`, `BACKEND_PORT`, `OPEN_CLOUD_API_KEY`, `NODE_ENV` |
| sf-data | `SF_DATA_READER_DATABASE_URL`, `SF_DATA_PORT` |
| sf-docs | `SF_DOCS_READER_DATABASE_URL`, `SF_DOCS_PORT`, `OPENROUTER_API_KEY` |
| ams-data | `AMS_DATA_READER_DATABASE_URL`, `AMS_DATA_PORT` |
| ams-docs | `AMS_DOCS_READER_DATABASE_URL`, `AMS_DOCS_PORT`, `OPENROUTER_API_KEY` |
| cloudflared | `TUNNEL_TOKEN` |

The deployment's OpenRouter keys are new keys, separate from team members' development keys, each with its own credit limit, so a key leaked from the Droplet can be revoked without stopping development, and spending by the deployment is visible on its own.

## Images

Each deployable unit has its own `Dockerfile` in its own directory and its own image, versioned and deployed independently: `backend/Dockerfile`, `san-francisco/mcp-servers/data/Dockerfile`, `san-francisco/mcp-servers/documents/Dockerfile`, the two Amsterdam servers' likewise, and `browser-app/Dockerfile` for the Caddy image with the built app.

Each is built with the repo root as its build context, because `yarn.lock` and the shared workspaces live there. An image contains only its own workspace and the workspaces it depends on:

| Image | Workspaces copied in |
|---|---|
| `policyhuis-backend` | `backend/`, `protocol/`, `shared/node-config/` |
| `policyhuis-sf-data`, `-sf-docs`, `-ams-data`, `-ams-docs` | The server's directory, `shared/node-config/` |
| `policyhuis-web` | `browser-app/`, `protocol/`, built; only the `vite build` output reaches the Caddy stage |

Each Dockerfile:

1. Starts from the Node 26 image and enables Corepack (installing it first if the image does not bundle it; **verify**).
2. Copies the root `package.json`, `.yarnrc.yml` and `yarn.lock`, and the manifests and sources of its workspaces, then runs `yarn workspaces focus <workspace> --production`, which installs only that workspace's dependencies from the shared lockfile.
3. Runs the workspace's `start` script (`node src/main.ts`) as a non-root user. TypeScript runs on Node's type stripping, as in development, so there is no compile step. Workspace packages stay symlinked from `node_modules` to their source, since Node does not strip types from files whose real path is under `node_modules`.

Every build context gets the same root `.dockerignore`, which leaves out every `.env`, `node_modules`, evaluation results and archives.

Images are built by a GitHub Actions workflow, started by hand (`workflow_dispatch`) for one image or several, and pushed to the GitHub Container Registry, tagged with the commit. Building on the Droplet itself would need it sized for `yarn install` rather than for serving.

## Deploying

`deploy/compose.yaml` defines the containers, the network and restart policies. The `ams-data` and `ams-docs` services sit under a Compose profile, `ams`, started only once their servers are enabled in the deployed server directory.

Each service's image tag is its own variable in `/opt/policyhuis/.env` (`BACKEND_TAG`, `SF_DATA_TAG`, …), so deploying one service never moves another. A deploy of one service is: the image workflow builds and pushes its image for a commit, then, on the Droplet, its tag is set and `docker compose pull <service> && docker compose up -d <service>` is run. The deploy workflow may later run those commands over SSH with a deploy key; at first they are run by hand.

### Migrations against the shared `app` database

The backend applies pending `app` migrations at startup. With one database for the deployment and team machines, the first backend to start with a new migration applies it, and every other backend then runs against the new schema:

- A migration is merged to `main` and deployed before anyone starts a backend with it locally, unless it only adds tables or nullable columns, which an older backend ignores.
- A migration a running deployed backend cannot work with, such as a dropped or renamed column, is not run against the shared database; it needs a planned switchover.
- A team member trying out a migration that is not yet merged points their backend at a [Neon branch](https://neon.com/docs/introduction/branching) of `app`, not at the shared database.

## Droplet

- Ubuntu LTS, with unattended security upgrades.
- A [DigitalOcean Cloud Firewall](https://docs.digitalocean.com/products/networking/firewalls/) allowing inbound SSH only, from the team's addresses; key-only SSH, no password login. `cloudflared` needs no inbound port.
- Docker Engine with the Compose plugin; the deployment's files in `/opt/policyhuis/`.
- Logs from each container through Docker's `local` logging driver, with size limits; the backend's spans and logs carry the request ID as in development.
- Each container has a Compose health check. The backend and each MCP server answer one cheap request when healthy; where a node has no such route, adding one is part of [Steps](#steps).

## Steps

1. **Domain and Cloudflare.** Register a domain (at [Cloudflare Registrar](https://www.cloudflare.com/domains/) or elsewhere, with its nameservers moved to Cloudflare), create the Zero Trust organization, and enable the one-time PIN login method.
2. **Environment files.** Add `NODE_ENV` to `BackendConfig.ts` and `backend/.env.example`, move the offered models and server URLs into `development.yaml` and `production.yaml`, and add the loader's cross-checks and the tests above.
3. **Images.** A `Dockerfile` per deployable unit and the root `.dockerignore` that leaves out every `.env`, `energy/ingest/private/`, `node_modules`, results and archives. Run the stack locally with `deploy/compose.yaml` and the team's development keys; answer the evaluation's San Francisco questions through Caddy, and measure memory with `docker stats`.
4. **Health checks** for the backend and the MCP servers.
5. **Droplet.** Create the account, the Droplet sized from step 3, the firewall, Docker and `/opt/policyhuis/.env`, with the deployment's own OpenRouter keys and their credit limits.
6. **Tunnel and Access.** Create the tunnel and its public hostname pointing at Caddy, the Allow application for the hostname, and the Bypass application for the dashboard. Check from a signed-out browser that asking redirects to the login page and that the dashboard loads.
7. **Image workflow.** The GitHub Actions workflow that builds and pushes the images.
8. **Streaming check.** Ask, through the hostname, a question that makes the model read for longer than 100 seconds between events, and confirm keepalives keep the stream open; this settles the **(verify)** in [Streaming to the browser](agent-loop.md#streaming-to-the-browser).

## Open questions

1. **The domain name.**
2. **Who holds the accounts:** DigitalOcean, Cloudflare, the domain and the deployment's OpenRouter keys are on a team member's card. Moving them to an organization's account before the hostname is shared beyond the team.
3. **Amsterdam:** whether the deployed server directory enables `ams-data` and `ams-docs`, which depends on their corpora being loaded.
4. **The invited list:** who is on it, and who maintains it in Cloudflare.
5. **Opening asking to the public** later needs more than Access: a challenge such as [Turnstile](https://developers.cloudflare.com/turnstile/), a per-address rate limit and a daily question budget in the backend. Out of scope here.

## References

- Cloudflare Tunnel: <https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/>
- Cloudflare Access policies: <https://developers.cloudflare.com/cloudflare-one/access-controls/policies/>
- Cloudflare one-time PIN login: <https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/>
- Cloudflare Zero Trust plans: <https://www.cloudflare.com/plans/zero-trust-services/>
- DigitalOcean Droplet pricing: <https://www.digitalocean.com/pricing/droplets>
- DigitalOcean App Platform limits: <https://docs.digitalocean.com/products/app-platform/details/limits/>
- DigitalOcean App Platform pricing: <https://docs.digitalocean.com/products/app-platform/details/pricing>
- Neon branching: <https://neon.com/docs/introduction/branching>
