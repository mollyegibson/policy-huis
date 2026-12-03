# Deployment Plan

Draft, November 20, 2026; **deployed November 30, 2026, at <https://policyhuis.fyi>** (see [Setting up the deployment](#setting-up-the-deployment) for every step taken). This plan hosts the whole stack (the browser app, the backend and the MCP servers) on one DigitalOcean Droplet, reached only through Cloudflare Tunnel, so the app answers questions when no team machine is running. Asking is limited to invited email addresses by Cloudflare Access; the evaluation dashboard is public. Ingestion stays on team machines.

## Decisions

Recorded November 20, 2026, by the San Francisco owner:

1. **Deploy everything that serves an answer:** the browser app, the backend and the MCP servers. Deploying only the browser app would leave it working only while a team machine runs the backend.
2. **The deployed app offers only `open_cloud`.** `frontier` is reached only by evaluation runs, from a backend on a team machine. The deployed backend holds no Anthropic key.
3. **Asking is limited to a list of email addresses** by [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/), with one-time PINs sent by email. The dashboard is public.
4. **Spending is capped at the provider:** the OpenRouter key the deployment uses has a $100 credit limit. Access and the backend's concurrency limit come before it; the cap is the backstop when they fail.
5. **The deployment and team machines share one `app` database.** Evaluation runs started on a team machine therefore appear on the deployed dashboard with no copying step.
6. **One Droplet runs everything, behind Cloudflare Tunnel,** rather than DigitalOcean App Platform (see [Why a Droplet](#why-a-droplet)).
7. **A new DigitalOcean account,** separate from any other project's.

Recorded November 28, 2026, by the San Francisco owner:

8. **Each deployable unit has its own secrets file,** so a container holds only its own node's secrets.
9. **Every merge to `main` is built and deployed,** accepting a few seconds' downtime per service while its container is replaced; an answer streaming from the backend at that moment is cut off.
10. **Posting evaluation results to the deployed backend needs a service token** we provision, through its own Access application (see [Access](#access)).
11. **The browser app hides the model toggle when one configuration is offered,** as production offers only `open_cloud`.
12. **SSH is open to every IPv4 address, with key-only login,** rather than to the team's addresses: the deploy job connects from GitHub's runners, whose addresses change with each run. Closing SSH to the internet would mean putting the Droplet and the deploy job on Tailscale.
13. **The Droplet is in New York (NYC3),** the DigitalOcean region nearest the Neon databases in AWS `us-east-2` (Ohio), since each question makes several database queries; it has 2 GiB of memory and 1 vCPU.

This deployment gives up, for now, the MVP plan's claim that each MCP server runs on its own group's hardware (see [Hosting model](mvp-technical-plan.md#hosting-model)): every server runs on the one Droplet. The servers are still separate processes that share nothing but MCP, so moving one to another machine later means changing its URL in the server directory.

## Architecture

```mermaid
flowchart LR
    user["Invited user's browser"]
    public["Anyone's browser"]
    subgraph cf["Cloudflare"]
        access["Access<br/>(email PIN; dashboard bypassed)"]
        edge["Tunnel endpoint<br/>policyhuis.fyi"]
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

**Sized November 28, 2026,** from `docker stats` sampled every second while the stack, run locally with `compose.local.yaml`, answered three questions (a rule plus data, a rule, and a data question) with the dashboard's data loaded alongside each:

| Container | Idle | Peak | Peak CPU, of one core |
|---|---|---|---|
| backend | 103 MiB | 117 MiB | 13% |
| sf-data | 74 MiB | 79 MiB | 4% |
| sf-docs | 71 MiB | 76 MiB | 4% |
| web (Caddy) | 17 MiB | 20 MiB | 2% |
| Total | 266 MiB | 292 MiB | |

That is the most the deployment carries, since it answers one question at a time (`open_cloud`'s `maxConcurrentQuestions: 1`). Not measured: the two Amsterdam servers (about 75 MiB each if they match San Francisco's), `cloudflared`, and the operating system and Docker, a few hundred MiB together, for roughly 0.8 to 1 GiB in all. A 2 GiB Droplet leaves about twice that for the servers' heaps growing over days. One deploy's images take about 1.5 GB of disk, since they share the Node base image; the deploy removes images no longer used. The measurement ran on an ARM Mac rather than the Droplet's x86 Linux, and over three questions; `docker stats` on the Droplet after some days of use checks it.

## Access

One Access application covers the hostname, with an Allow policy listing the invited email addresses and the one-time PIN login method. The [free plan covers up to 50 users](https://www.cloudflare.com/plans/zero-trust-services/).

The dashboard needs no login. A second Access application on its paths has a Bypass policy: the dashboard page, the browser app's static assets it loads, and the dashboard's read endpoints, which the [Energy Estimates Plan](energy.md) defines. `POST /api/v1/questions` and `GET /api/v1/models` stay behind the Allow policy.

A third Access application covers `POST /api/v1/evaluation-comparisons` with a Service Auth policy only, so the public dashboard's data can be posted only with a service token we provision, never by an invited user's login. The evaluation normally posts to a backend on a team machine; the token is for posting to the deployed one, which the evaluation does not yet support (it sends no `CF-Access-Client-Id` or `CF-Access-Client-Secret` header). Its Client ID and Secret are kept in a password manager, not in any `.env`, until it does.

The three applications overlap, and the most specific path wins, across applications as [Cloudflare's application paths documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/) describes. **Checked November 30, 2026,** with signed-out requests to the deployed hostname: `GET /api/v1/evaluation-comparisons/latest` is answered (the Bypass application's path is more specific than the Service Auth application's `api/v1/evaluation-comparisons`, which otherwise covers it), `POST /api/v1/evaluation-comparisons` is refused with 403, and `POST /api/v1/questions` is redirected to the login page (see [Checks](#7-checks)). Access matches paths, not methods, so a public read endpoint under `api/v1/evaluation-comparisons` must be listed in the Bypass application by its own path.

Anything automated that must ask the deployed backend, such as a later evaluation workflow, uses an [Access service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) under its own Service Auth policy, never a person's login.

The backend does not verify Access's signed header itself in this plan: the tunnel is its only route in. Verifying `Cf-Access-Jwt-Assertion` becomes necessary if the backend is ever exposed another way.

## Configuration

The backend's configuration is split by what each value varies with, following the rule "use the lowest layer that can express what the value varies with":

| Varies with | Where | Values |
|---|---|---|
| Nothing | `backend/config/agent.yaml`, `backend/config/servers.yaml` | Every model configuration's settings, the loop, tools, keepalive, trace and prompt settings; each server's name, label and tool prefix |
| The environment | `backend/config/development.yaml`, `backend/config/production.yaml` | The model configurations offered and the default; each server's URL and whether it is enabled; the comparison the dashboard is pinned to, if any |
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
  ams-data: { url: http://ams-data:8083/mcp }
  ams-docs: { url: http://ams-docs:8084/mcp, enabled: false }
dashboard:
  comparison: c38e0ecf-89bf-476b-b82d-19dec0830273 # optional; without it, the latest comparison
```

`development.yaml` has the same shape, offering `[open_cloud, frontier]` with `localhost` URLs. The files are not merged as YAML. Each is decoded by its own schema, and the loader combines them, failing at startup with an error naming the file to fix when:

- an offered or default configuration has no entry under `agent.yaml`'s `configurations`;
- a server in `servers.yaml` has no entry in the environment file, or the environment file names a server `servers.yaml` does not list;
- `dashboard.comparison` names a comparison the `app` database does not hold (checked when the backend connects to it).

**The dashboard can be pinned** to an earlier comparison, so a run that went wrong can be taken off the public dashboard without deleting it. Without `dashboard.comparison`, `GET /api/v1/evaluation-comparisons/latest` serves the comparison that started last; with it, that comparison, whatever has been posted since. Reposting an earlier comparison changes nothing, since a repeated comparison ID is ignored. Pinning and unpinning are pull requests to `production.yaml`; every comparison stays stored. Production was pinned November 30, 2026, to the run of November 28, 22:44 UTC (`c38e0ecf-…`); development is not pinned, so a team machine's dashboard shows its newest run.

**Built November 28, 2026** (`backend/src/config/Environment.ts`): `model.offered`, `model.default` and each server's `url` and `enabled` are in the environment files, not in `agent.yaml` and `servers.yaml`. `backend/test/Config.test.ts` loads both checked-in environments and checks that `production` offers no configuration other than `open_cloud`, so the deployed app cannot expose `frontier` through a configuration change alone.

Every image ships `backend/config/` whole, and `NODE_ENV` picks the file, so one image runs in either environment. Changing a production value is a pull request, an image build and a deploy; no deployment-only file overrides the repository.

The MCP servers have no values that differ by environment: their ports, database URLs and keys are already environment variables, and their `config/*.yaml` files hold the same values everywhere. The browser app needs none either, since it calls `/api` on its own origin.

Secrets come from one file per deployable unit on the Droplet, `/opt/policyhuis/secrets/<service>.env`, owned by root and readable only by root, each passed to its own container with Compose's `env_file`, so a container never holds another node's secrets. Each node's `.env`-first provider finds no `.env` inside its image and reads the environment (see `shared/node-config/src/DotEnv.ts`). What is the same on every deployment (`NODE_ENV=production`, each node's port, Caddy's upstream) is set in `deploy/compose.yaml`'s `environment`, which wins over the secrets file:

| Secrets file | Variables | Set by `compose.yaml` |
|---|---|---|
| `backend.env` | `APP_DATABASE_URL`, `OPEN_CLOUD_API_KEY` | `NODE_ENV`, `BACKEND_PORT` |
| `sf-data.env` | `SF_DATA_READER_DATABASE_URL` | `SF_DATA_PORT` |
| `sf-docs.env` | `SF_DOCS_READER_DATABASE_URL`, `OPENROUTER_API_KEY` | `SF_DOCS_PORT` |
| `ams-data.env` | `AMS_DATA_READER_DATABASE_URL` | `AMS_DATA_PORT` |
| `ams-docs.env` | `AMS_DOCS_READER_DATABASE_URL`, `OPENROUTER_API_KEY` | `AMS_DOCS_PORT` |
| `cloudflared.env` | `TUNNEL_TOKEN` | — |

The deployment's OpenRouter keys are new keys, separate from team members' development keys, each with its own credit limit, so a key leaked from the Droplet can be revoked without stopping development, and spending by the deployment is visible on its own.

## Images

Each deployable unit has its own `Dockerfile` in its own directory and its own image, versioned and deployed independently: `backend/Dockerfile`, `san-francisco/mcp-servers/data/Dockerfile`, `san-francisco/mcp-servers/documents/Dockerfile`, the two Amsterdam servers' likewise, and `browser-app/Dockerfile` for the Caddy image with the built app.

Each is built with the repo root as its build context, because `yarn.lock` and the shared workspaces live there. An image contains only its own workspace and the workspaces it depends on:

| Image | Workspaces copied in |
|---|---|
| `policyhuis-backend` | `backend/`, `protocol/`, `shared/node-config/` |
| `policyhuis-sf-data`, `-sf-docs`, `-ams-data`, `-ams-docs` | The server's directory, `shared/node-config/` |
| `policyhuis-web` | `browser-app/`, `protocol/`, built; only the `vite build` output reaches the Caddy stage |

**Built November 28, 2026.** Each Dockerfile has two stages:

1. **Dependencies.** From `node:26.9.0-trixie-slim`, which, like every Node image from 25 on, bundles neither Corepack nor Yarn, so Corepack is installed with npm at a pinned version and enabled. It copies the root `package.json`, `.yarnrc.yml` and `yarn.lock` and every workspace's `package.json` (with `COPY --parents`, so a new workspace needs no Dockerfile change), then runs `yarn workspaces focus <workspace> --production`, which installs only that workspace's dependencies from the shared lockfile. Every manifest is copied so that the lockfile resolves as it does in the repository; the build fails if `yarn.lock` changes.
2. **Runtime.** From the same image, it copies the installed `node_modules` and the manifests, then the sources each node reads at runtime: its `src/`, the shared workspaces' `src/`, and its files beside them (the backend's `config/`, `drizzle/` and `prompts/`; the docs servers' `config/`). It runs `node src/main.ts` from the workspace's directory as the image's `node` user. TypeScript runs on Node's type stripping, as in development, so there is no compile step. Workspace packages stay symlinked from `node_modules` to their source, since Node does not strip types from files whose real path is under `node_modules`.

The images do not set `NODE_ENV`; Compose does (see [Configuration](#configuration)).

The root `.dockerignore` is an allowlist: only the manifests, the lockfile and the directories above reach a build context, and every `.env` and `node_modules` is left out even within them. Secrets, `energy/ingest/private/`, archives and results therefore cannot reach an image through a new directory nobody thought to exclude.

`browser-app/Dockerfile` builds the app with `vite build` in a Node stage (installing the workspace's development dependencies, which the build needs) and copies only `dist/` into `caddy:2.11.9-alpine`, with `browser-app/Caddyfile`. Caddy listens on 8080 as `nobody`, serves the app with `index.html` for any path that is not a file (so `/dashboard` loads), marks the hashed `/assets/*` immutable and `index.html` `no-cache`, and proxies `/api/*` to `BACKEND_UPSTREAM` without compression, flushing each `text/event-stream` write.

**Two workflows split checking from deploying.** `.github/workflows/ci.yaml` (CI) runs on every pull request and every push to `main`, with these jobs in parallel:

| Job | Checks |
|---|---|
| `lint`, `format-check`, `typecheck` | `yarn lint`, `yarn format:check`, `yarn typecheck` |
| `test` | `yarn test`, every TypeScript workspace; the server tests' PostGIS containers run on the runner's Docker |
| `migrations-drift` | `drizzle-kit generate` writes nothing, so every change to `schema.ts` has its committed migration |
| `python` | For each Python project: `uv sync --locked`, `ruff check`, `ruff format --check`, `pytest` |
| `image` | Each of the six images builds, without being pushed |

`ci-passed` fails unless every job passed, and is the one check branch protection on `main` requires, so a pull request cannot merge with a failing check. The shared steps (Node 26, Corepack, `yarn install --immutable`) are a composite action, `.github/actions/setup-yarn`. Every action is pinned to a commit, with its release in a comment, since a tag can be moved to other code and some actions publish no major-version tag.

`.github/workflows/deploy.yaml` (Deploy) runs when CI completes on a push to `main`, and only if it passed. It builds each image from that commit and pushes it to the GitHub Container Registry as `ghcr.io/<owner>/<image>`, tagged with the commit and with `main`; the deploy job follows (see [Deploying](#deploying)). Images are rebuilt after the merge rather than pushed from the pull request, because the merged commit differs from the pull request's, and a pull request's build cache is not visible to `main`. Building on the Droplet itself would need it sized for `yarn install` rather than for serving.

## Deploying

`deploy/compose.yaml` defines the containers, the network and restart policies; nothing publishes a port. `ams-docs` sits under a Compose profile of its own, `ams-docs`, started only once its server is enabled in `production.yaml`; `ams-data`, enabled since November 30, 2026, always runs, and the backend starts after it.

Every service runs the images built from one commit, `TAG` in `/opt/policyhuis/.env`. That file's `COMPOSE_PROFILES` turns on `cloudflared` (`tunnel`), once the tunnel exists, and the Amsterdam documents server (`ams-docs`).

**Each deploy is automatic.** `deploy.yaml`'s `deploy` job, after the six images are pushed, connects to the Droplet over SSH and sends the commit, with `deploy/compose.yaml` from that commit on standard input. On the Droplet, `deploy/deploy.sh`, installed by hand as `/opt/policyhuis/deploy.sh`:

1. refuses anything but a 40-character commit hash;
2. checks the received `compose.yaml` with the new `TAG` (`docker compose config`), so a missing secrets file stops the deploy before anything changes;
3. installs `compose.yaml`, sets `TAG` and keeps the rest of `.env`;
4. pulls the images and runs `docker compose up -d --wait`, which replaces only the containers whose image changed and fails the job if one does not come up within three minutes;
5. removes images no running container uses, and appends the commit to `deploys.log`.

**The deploy key can do nothing else.** It is a key made for the deployment, with no passphrase, since the job cannot type one. Its public half is in root's `authorized_keys` with `restrict,command="/opt/policyhuis/deploy.sh"`, so it gets no shell, no file copying and no forwarding, and whatever command it sends becomes `deploy.sh`'s argument. Its private half is the `DEPLOY_SSH_KEY` secret of the repository's `production` environment, beside the variables `DEPLOY_HOST` and `DEPLOY_KNOWN_HOSTS` (the Droplet's ED25519 host key, so the job refuses any other machine at that address). The Droplet pulls from the GitHub Container Registry with a read-only token (`read:packages`), since the images are private.

Rolling back is running `deploy.sh` with an earlier commit, by SSH as root on the Droplet: `/opt/policyhuis/deploy.sh <commit> < /opt/policyhuis/compose.yaml`. A change to `deploy.sh` itself is copied to the Droplet by hand.

### Running locally

`deploy/compose.local.yaml` builds every image from the working tree and gives each container its node's own `.env` as its secrets file; `compose.yaml`'s `environment` still wins, so the stack runs as production (`NODE_ENV=production`, the deployment's ports and server URLs) with development keys. From the repository root:

```sh
TAG=local docker compose -f deploy/compose.yaml -f deploy/compose.local.yaml up --build -d
```

The app is then at <http://localhost:8088>; `docker compose -p policyhuis down` stops it. `cloudflared` is left out, under a `tunnel` profile, since it needs the deployment's token. Run on November 28, 2026: the backend connected to both San Francisco servers, offered only `open_cloud`, and streamed an answer through Caddy with its lookups, text and `Complete` with an energy estimate.

### Migrations against the shared `app` database

The backend applies pending `app` migrations at startup. With one database for the deployment and team machines, the first backend to start with a new migration applies it, and every other backend then runs against the new schema:

- A migration is merged to `main` and deployed before anyone starts a backend with it locally, unless it only adds tables or nullable columns, which an older backend ignores.
- A migration a running deployed backend cannot work with, such as a dropped or renamed column, is not run against the shared database; it needs a planned switchover.
- A team member trying out a migration that is not yet merged points their backend at a [Neon branch](https://neon.com/docs/introduction/branching) of `app`, not at the shared database.

## Droplet

- `s-1vcpu-2gb` (Basic, Regular, 2 GiB, 1 vCPU, $12 a month) in NYC3, Ubuntu 26.04 LTS x64, with unattended security upgrades, which DigitalOcean's image turns on.
- A [DigitalOcean Cloud Firewall](https://docs.digitalocean.com/products/networking/firewalls/) allowing inbound SSH only, from any IPv4 address (decision 12); key-only SSH, with password login refused explicitly in the SSH server's configuration. `cloudflared` needs no inbound port, and the app's users never connect to the Droplet: their requests reach it through the tunnel. Public IPv4 only; the Droplet has no IPv6 address. DigitalOcean's web console reaches the Droplet whatever the firewall allows.
- Docker Engine 29.10.1 with the Compose plugin 5.8.1, from Docker's own apt repository; the deployment's files in `/opt/policyhuis/`.
- Logs from each container through Docker's `local` logging driver, with size limits; the backend's spans and logs carry the request ID as in development.
- Each container has a Compose health check. The backend and each MCP server answer one cheap request when healthy; where a node has no such route, adding one is part of [Steps](#steps).

What is on the Droplet:

| Path | Contents | Written by |
|---|---|---|
| `/opt/policyhuis/compose.yaml` | `deploy/compose.yaml` from the deployed commit | `deploy.sh` |
| `/opt/policyhuis/.env` | `TAG=<commit>`, `COMPOSE_PROFILES=tunnel` | `TAG` by `deploy.sh`; the rest by hand |
| `/opt/policyhuis/deploy.sh` | `deploy/deploy.sh`, mode 700 | By hand, with `scp` |
| `/opt/policyhuis/deploys.log` | One line per deploy: time and commit | `deploy.sh` |
| `/opt/policyhuis/secrets/` | One `<service>.env` per container (see [Configuration](#configuration)); directory mode 700, files 600 | By hand, on the Droplet |
| `/root/.ssh/authorized_keys` | Each team member's login key and the restricted deploy key | By hand (see [How to give SSH access to a teammate](#how-to-give-ssh-access-to-a-teammate)) |
| `/root/.docker/config.json` | The GitHub Container Registry login | `docker login` |

## Setting up the deployment

Every step taken to deploy, November 28 to 30, 2026, in order, so the deployment can be rebuilt from nothing. Commands marked **Mac** run from the repository root on a team member's machine; commands marked **Droplet** run as root in an SSH session on the Droplet. `<droplet-ip>` is the Droplet's public IPv4 address, recorded as the `DEPLOY_HOST` variable of the repository's `production` environment. No secret appears here: each is typed on the Droplet or pasted into GitHub or Cloudflare by the person creating it, never into a chat, a commit or a shell command line.

### 1. DigitalOcean account and Droplet

1. Sign up at <https://cloud.digitalocean.com/registrations/new> with a new account (decision 7) and add a payment method.
2. **Mac:** make a login key for the Droplet, kept in `~/.ssh/`, never in the repository:

   ```sh
   ssh-keygen -t ed25519 -f ~/.ssh/policyhuis_droplet -C "policyhuis droplet"
   pbcopy < ~/.ssh/policyhuis_droplet.pub
   ```

   Add the public half in DigitalOcean under **Settings → Security → SSH Keys → Add SSH Key**. DigitalOcean copies keys onto a Droplet only when the Droplet is created; a key added later goes into `/root/.ssh/authorized_keys` by hand through **Droplet → Access → Launch Droplet Console**.
3. **Create → Droplets:** region **New York, NYC3**; image **Ubuntu 26.04 LTS x64**; size **Basic → Regular → 2 GB / 1 CPU** (see [sizing](#why-a-droplet)); authentication **SSH Key**, with the key from step 2 ticked; **Monitoring** on (free; graphs memory over time); no backups (the data is in Neon and the images are rebuilt from git); public IPv4 only.
4. **Networking → Firewalls → Create Firewall:** one inbound rule, **SSH, TCP 22, from All IPv4** (decision 12), with every other inbound rule deleted; outbound left as created; applied to the Droplet.
5. **Mac:** connect, accepting the host key, whose fingerprint is shown on first connection:

   ```sh
   ssh -i ~/.ssh/policyhuis_droplet root@<droplet-ip>
   ```

### 2. The Droplet's software

**Droplet:** Docker from [Docker's apt repository](https://docs.docker.com/engine/install/ubuntu/), since Ubuntu's `docker.io` package lacks the Compose plugin:

```sh
apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker run --rm hello-world
docker compose version
```

DigitalOcean's image already refuses password logins when a Droplet is created with key authentication (`sshd -T` shows `passwordauthentication no` and `kbdinteractiveauthentication no`). Two optional hardening steps, recommended but not confirmed as applied:

```sh
# Make key-only login our own setting rather than the image's; sshd uses the first value it reads, and 10- sorts first.
cat > /etc/ssh/sshd_config.d/10-policyhuis.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
sshd -t && systemctl reload ssh

# 2 GiB of swap, so running out of memory slows a container rather than killing it mid-answer.
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

Keep the first SSH session open until a new `ssh` from the Mac succeeds after reloading `sshd`.

### 3. Secrets files and the registry login

**Droplet:** the deployment directory and one empty secrets file per running service, readable only by root:

```sh
install -d -m 700 /opt/policyhuis/secrets
cd /opt/policyhuis/secrets
for f in backend sf-data sf-docs ams-data; do install -m 600 /dev/null $f.env; done
nano backend.env    # and likewise sf-data.env, sf-docs.env, ams-data.env
```

Each file holds the variables in the [secrets table](#configuration), one `NAME=value` per line, typed on the Droplet. The file names must match `compose.yaml`'s `env_file` exactly (`sf-docs.env`, not `sf-documents.env`); `ls -l /opt/policyhuis/secrets` should show every file as `-rw-------`. `NODE_ENV` and the ports are left out, since Compose sets them. The two OpenRouter keys (`OPEN_CLOUD_API_KEY`, `OPENROUTER_API_KEY`) are keys made for the deployment at <https://openrouter.ai/keys>, each with a credit limit (decision 4); the database URLs are the reader and `app` URLs the team uses.

The images are private, so the Droplet logs in to the GitHub Container Registry with a classic personal access token (**GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)**) that has only the `read:packages` scope. **Droplet:**

```sh
docker login ghcr.io -u mollyegibson    # paste the token at the password prompt
```

Docker stores it in `/root/.docker/config.json`, readable only by root.

### 4. GitHub

1. **CI and branch protection.** Once `ci.yaml` had run once on `main` (so `ci-passed` appears in the list): **Settings → Branches → Add rule** for `main` → **Require status checks to pass before merging** → `ci-passed`. Changes to `main` then go through pull requests.
2. **Mac:** the deploy key, with no passphrase, since the job cannot type one:

   ```sh
   ssh-keygen -t ed25519 -f ~/.ssh/policyhuis_deploy -C "policyhuis deploy" -N ""
   ```

3. **Mac:** install `deploy.sh` and authorize the deploy key, locked to it:

   ```sh
   scp -i ~/.ssh/policyhuis_droplet deploy/deploy.sh root@<droplet-ip>:/opt/policyhuis/deploy.sh
   ssh -i ~/.ssh/policyhuis_droplet root@<droplet-ip> 'chmod 700 /opt/policyhuis/deploy.sh'
   printf 'restrict,command="/opt/policyhuis/deploy.sh" %s\n' "$(cat ~/.ssh/policyhuis_deploy.pub)" \
     | ssh -i ~/.ssh/policyhuis_droplet root@<droplet-ip> 'cat >> /root/.ssh/authorized_keys'
   ```

4. **Settings → Environments → New environment** `production`:
   - **Deployment branches and tags:** selected branches, `main`, so only `main` can use the key.
   - **Environment secret** `DEPLOY_SSH_KEY`: the deploy key's private half (`pbcopy < ~/.ssh/policyhuis_deploy`, the file without `.pub`).
   - **Environment variable** `DEPLOY_HOST`: the Droplet's IPv4 address.
   - **Environment variable** `DEPLOY_KNOWN_HOSTS`: one line, `<droplet-ip> ssh-ed25519 <host key>`, the Droplet's ED25519 host key as accepted on first connection (the line for the Droplet in `~/.ssh/known_hosts`, or `ssh-keyscan -t ed25519 <droplet-ip>` checked against the fingerprint shown then).

   Once GitHub holds the private key, the local copy can be deleted (`rm ~/.ssh/policyhuis_deploy`); a lost key is replaced by repeating steps 2 to 4.

### 5. First deploy

Merging to `main` runs CI, then Deploy, which builds and pushes the six images and runs `deploy.sh` on the Droplet. The first deploy can also be run by hand from the Mac with the deploy key, to see any error directly: **Mac**, with the full hash of a commit whose images are already in the registry:

```sh
ssh -i ~/.ssh/policyhuis_deploy -o IdentitiesOnly=yes root@<droplet-ip> <commit> < deploy/compose.yaml
```

**Droplet:** check what is running and what was deployed:

```sh
cd /opt/policyhuis && docker compose ps && cat deploys.log
```

Before the first deploy, `/opt/policyhuis` has no `compose.yaml`, so `docker compose` there answers "no configuration file provided".

### 6. Cloudflare

The domain, `policyhuis.fyi`, is registered with its nameservers on Cloudflare. Everything else is in the **Zero Trust** dashboard. Cloudflare has moved some of its pages between dashboard versions; where two locations are given, one of them applies.

1. **Zero Trust organization.** **Zero Trust** in the Cloudflare dashboard's sidebar → team name `policyhuis`, so the login page is `policyhuis.cloudflareaccess.com`; the **Free** plan.
2. **One-time PIN login.** **Integrations → Identity providers → Add an identity provider → One-time PIN**, or **Settings → Authentication → Login methods → Add new → One-time PIN**. Without a login method, Access blocks invited users with no way to enter their email.
3. **Service token.** **Access → Service Auth → Service Tokens → Create**, named `policyhuis-evaluation`. The Client Secret is shown once; the Client ID and Secret go into a password manager (see [Access](#access)).
4. **Three Access applications,** each **Access → Applications → Add an application → Self-hosted**, each with its policy attached in the application itself:

   | Application | Destinations, on `policyhuis.fyi` with no subdomain | Policy |
   |---|---|---|
   | PolicyHuis | No path: the whole hostname | **Allow**, Include **Emails**: the invited addresses. Login methods: One-time PIN |
   | PolicyHuis dashboard | One destination per path: `dashboard`, `dashboard/*`, `assets/*`, `api/v1/evaluation-comparisons/latest`, `api/v1/evaluation-comparisons/*/questions/*` | **Bypass**, Include **Everyone** |
   | PolicyHuis evaluation posting | Path `api/v1/evaluation-comparisons` | **Service Auth**, Include **Service Token** `policyhuis-evaluation` |

   Access policies belong to applications, which Cloudflare enforces by hostname and path before a request reaches the tunnel; nothing about Access is set on the tunnel. Create the applications before the tunnel's route, so the hostname is never reachable without them.
5. **Tunnel.** **Networks → Tunnels → Create a tunnel → Cloudflared**, named `policyhuis-droplet`. On the install screen choose **Docker**, but do not run the command shown: copy only its token, the `eyJ…` string after `--token`.
6. **Droplet:** give `cloudflared` the token and turn on its profile:

   ```sh
   install -m 600 /dev/null /opt/policyhuis/secrets/cloudflared.env
   nano /opt/policyhuis/secrets/cloudflared.env    # one line: TUNNEL_TOKEN=<token>
   cd /opt/policyhuis
   echo 'COMPOSE_PROFILES=tunnel' >> .env
   docker compose up -d
   docker compose ps
   ```

   The token is typed in an editor so it stays out of shell history. `deploy.sh` keeps `COMPOSE_PROFILES` on every later deploy. The tunnel's **Overview** in Cloudflare then shows one replica and **Healthy**.
7. **Route.** On the tunnel, **Routes → Add route** (or **+ Add route** on its Overview) → **Published application**: subdomain empty, domain `policyhuis.fyi`, path empty, service `http://web:8080` (type HTTP, URL `web:8080`, where the form splits them). `web` is the Compose service name, which `cloudflared` reaches on the Compose network; Caddy listens on plain HTTP and Cloudflare terminates TLS. Saving the route creates the DNS record; an existing A, AAAA or CNAME record for the bare domain must be deleted first under **DNS → Records**.
8. **HTTPS redirects.** For `policyhuis.fyi`, **SSL/TLS → Edge Certificates → Always Use HTTPS** on. Not yet done as of November 30, 2026: `http://policyhuis.fyi/dashboard` is answered over plain HTTP rather than redirected.

### 7. Checks

**Mac**, signed out, after any change to the Access applications:

```sh
for p in / /dashboard /api/v1/evaluation-comparisons/latest /api/v1/models; do
  printf '%-45s ' "GET $p"; curl -s -o /dev/null -w '%{http_code}\n' "https://policyhuis.fyi$p"; done
asset=$(curl -s https://policyhuis.fyi/dashboard | grep -oE '/assets/[^"]+\.js' | head -1)
printf '%-45s ' "GET $asset"; curl -s -o /dev/null -w '%{http_code}\n' "https://policyhuis.fyi$asset"
for p in /api/v1/questions /api/v1/evaluation-comparisons; do
  printf '%-45s ' "POST $p"; curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' "https://policyhuis.fyi$p"; done
```

| Request, signed out | Expected | November 30, 2026 |
|---|---|---|
| `GET /`, `GET /api/v1/models`, `POST /api/v1/questions` | 302 to `policyhuis.cloudflareaccess.com` | 302 |
| `GET /dashboard`, `GET /assets/…`, `GET /api/v1/evaluation-comparisons/latest`, `GET /api/v1/evaluation-comparisons/<id>/questions/<id>` | 200 | 200 |
| `POST /api/v1/evaluation-comparisons`, without the service token | 403 | 403 |

A 400 on either `POST` means the request reached the backend, which rejected the empty body: Access is not covering that path. Then sign in from a browser with an invited address: Access emails a PIN, and the chat page answers a question.

### Changing the deployment later

| Change | How |
|---|---|
| Code, `compose.yaml`, `production.yaml` | A pull request; merging deploys it |
| A service's secret | Edit its file in `/opt/policyhuis/secrets/` on the Droplet before merging the change that needs it; for an existing secret, `docker compose up -d --force-recreate <service>` |
| `deploy/deploy.sh` | Merge it, then copy it by hand with the `scp` and `chmod` in [GitHub](#4-github) |
| Who can log in to the Droplet | See [How to give SSH access to a teammate](#how-to-give-ssh-access-to-a-teammate) |
| Who may ask | The **Emails** list in the PolicyHuis application's Allow policy |
| What the public dashboard shows | `dashboard.comparison` in `production.yaml`, a comparison ID from the run's `evaluation/results/<run>/comparison.json`; remove it to show the latest. A pull request; the deploy fails if the comparison is not stored |
| A new public dashboard endpoint | Add its path to the PolicyHuis dashboard application, then rerun the [checks](#7-checks) |
| Switching on `ams-docs` | On the Droplet, fill `ams-docs.env` and set `COMPOSE_PROFILES=tunnel,ams-docs` in `/opt/policyhuis/.env`; then a pull request removing its `enabled: false` from `production.yaml` and its profile from `compose.yaml`. The profile goes on before the merge, so the deploy's Compose check finds the secrets file |
| Rolling back | Revert the pull request and merge the revert; in an emergency, on the Droplet, `/opt/policyhuis/deploy.sh <older-commit> < /opt/policyhuis/compose.yaml` |
| Rotating the tunnel token | **Rotate token** on the tunnel's Overview, then replace `TUNNEL_TOKEN` in `cloudflared.env` and `docker compose up -d --force-recreate cloudflared` |

### How to give SSH access to a teammate

Each person logs in with their own key, so one person's access can be removed without touching anyone else's. Every login is as root, with the same access as everyone else, including the secrets in `/opt/policyhuis/secrets/`.

1. **The teammate, on their Mac:** make a key, with their name in its comment so its line in `authorized_keys` can be told apart from the others, and a passphrase when asked:

   ```sh
   ssh-keygen -t ed25519 -f ~/.ssh/policyhuis_droplet -C "<name> policyhuis droplet"
   pbcopy < ~/.ssh/policyhuis_droplet.pub
   ```

   The copied line (`ssh-ed25519 AAAA… <name> policyhuis droplet`) is the public half and safe to send; the file without `.pub` never leaves their machine.
2. **Put the public half in root's `authorized_keys`.** Adding it under DigitalOcean's **Settings → Security → SSH Keys** is not enough: DigitalOcean copies keys only onto Droplets created afterwards. Either way below appends a line; use `>>`, never `>`, which would replace every key, the deploy key included.
   - **The DigitalOcean account owner,** for their own key or anyone's: **Droplet → Access → Launch Droplet Console**, then
     ```sh
     echo '<public key line>' >> /root/.ssh/authorized_keys
     ```
   - **Anyone who can already log in, from their Mac:**
     ```sh
     echo '<public key line>' | ssh -i ~/.ssh/policyhuis_droplet root@<droplet-ip> 'cat >> /root/.ssh/authorized_keys'
     ```

   Adding the key under **Settings → Security → SSH Keys** as well puts it on any Droplet created later.
3. **The teammate connects** with `ssh -i ~/.ssh/policyhuis_droplet root@<droplet-ip>`. The address is the `DEPLOY_HOST` variable of the repository's `production` environment; the host key offered on first connection should match `DEPLOY_KNOWN_HOSTS` beside it. Then `cd /opt/policyhuis` for `docker compose ps`, `docker compose logs -f <service>` and `docker compose exec <service> sh`.

**Removing access** is deleting that person's line, found by its comment, from `/root/.ssh/authorized_keys` (`nano /root/.ssh/authorized_keys` on the Droplet), leaving the `restrict,command=…` deploy key's line in place.

## Steps

1. **Domain and Cloudflare.** Register a domain (at [Cloudflare Registrar](https://www.cloudflare.com/domains/) or elsewhere, with its nameservers moved to Cloudflare), create the Zero Trust organization, and enable the one-time PIN login method. Done November 30, 2026: `policyhuis.fyi`, team `policyhuis`.
2. **Environment files.** Add `NODE_ENV` to `BackendConfig.ts` and `backend/.env.example`, move the offered models and server URLs into `development.yaml` and `production.yaml`, and add the loader's cross-checks and the tests above. Built November 28, 2026.
3. **Images.** A `Dockerfile` per deployable unit and the root `.dockerignore` (built November 28, 2026; each image starts and answers locally). Run the stack locally with `deploy/compose.yaml` and the team's development keys; answer the evaluation's San Francisco questions through Caddy, and measure memory with `docker stats`.
4. **Health checks** for the backend and the MCP servers, so Compose starts the backend after the servers and Caddy after the backend. A request that reaches the backend while it is still starting (applying migrations, connecting to the servers) waits without an answer rather than failing, which was seen in the local run; a health check that Caddy's proxy waits on would turn that into a quick retry.
5. **Droplet.** Create the account, the Droplet sized from step 3, the firewall, Docker, `/opt/policyhuis/.env` and the secrets files, with the deployment's own OpenRouter keys and their credit limits. Done November 28 to 29, 2026 (see [Setting up the deployment](#setting-up-the-deployment)).
6. **Tunnel and Access.** Create the tunnel and its public hostname pointing at Caddy (`http://web:8080`), the Allow application for the hostname, the Bypass application for the dashboard, and the Service Auth application for posting evaluation results, with its service token. Check from a signed-out browser that asking redirects to the login page and that the dashboard loads, and that posting results without the token is refused. Done November 30, 2026, and checked (see [Checks](#7-checks)); **Always Use HTTPS** is still to turn on.
7. **Workflows.** `ci.yaml`, which checks every pull request and push to `main`, and `deploy.yaml`, which builds and pushes the images after CI passes on `main` and deploys them. Branch protection on `main` requiring `ci-passed`, set in the repository's settings. Done November 29, 2026; both workflows have run on GitHub and deployed to the Droplet.
8. **Streaming check.** Ask, through the hostname, a question that makes the model read for longer than 100 seconds between events, and confirm keepalives keep the stream open; this settles the **(verify)** in [Streaming to the browser](agent-loop.md#streaming-to-the-browser).

## Open questions

1. **The domain name.** Settled November 30, 2026: `policyhuis.fyi`.
2. **Who holds the accounts:** DigitalOcean, Cloudflare, the domain and the deployment's OpenRouter keys are on a team member's card. Moving them to an organization's account before the hostname is shared beyond the team.
3. **Amsterdam:** `ams-data` is enabled in the deployment from November 30, 2026; `ams-docs` waits on its corpus being ready.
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
- Docker Engine on Ubuntu: <https://docs.docker.com/engine/install/ubuntu/>
- `authorized_keys` options (`restrict`, `command=`): <https://man.openbsd.org/sshd#AUTHORIZED_KEYS_FILE_FORMAT>
- Cloudflare Access application paths: <https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/>
- Cloudflare Access service tokens: <https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/>
