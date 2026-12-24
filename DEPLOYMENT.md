# Synapse AI — Production Deployment Guide

This guide targets the existing Hostinger Ubuntu 24.04 VPS (4 CPU / 16 GB RAM / 200 GB storage) with Docker Engine + Compose already installed and an existing non-Docker Nginx owning ports `80`, `443`, and `1935`.

The production stack is isolated from local development:

- Local development keeps using `docker-compose.yml` (Postgres/Redis/MinIO only).
- Production uses `docker-compose.prod.yml` and publishes only the Next.js frontend on `127.0.0.1:3001`.
- PostgreSQL, Redis, and MinIO are private to the Docker `synapse_prod_data` network and have no host ports.
- Host Nginx continues to terminate TLS and proxy to `http://127.0.0.1:3001`.
- Deployment is performed with a source ZIP copied over SCP; no Git checkout or pull is required on the VPS.

No step below has been run against the live VPS.

## 1. Rotate exposed credentials first

`backend/.env` and `backend/uploads/` were committed to Git in the existing repository. Treat every value in the tracked env file as compromised.

1. Rotate at least: Clerk keys, Gemini API key, DeepSeek key, OpenRouter key, Figma token, PostgreSQL password, and MinIO credentials.
2. Never copy `backend/.env`, `frontend/.env.local`, `.env.prod`, or `backend/uploads/` into the deployment ZIP. Section 3 lists the exact exclusions.
3. Repository history cleanup is a separate security decision. Do not rewrite history as part of a deployment; if that is done later, coordinate backups and collaborators first.
4. Confirm concrete secrets are not present in the deployment ZIP before uploading it.

## 2. Configure the production environment on the VPS

On the VPS, from the project directory (`/opt/synapse-ai`):

```bash
cd /opt/synapse-ai
if [ ! -f .env.prod ]; then
  cp .env.prod.example .env.prod
  chmod 600 .env.prod
fi
```

Edit `.env.prod` and replace every `CHANGE_ME` value:

- `CORS_ORIGINS` must be `["https://product-manager.hsiapp.is"]`.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `CLERK_JWKS_URL` must all belong to the same Clerk production application. Use the live instance JWKS URL, normally `https://<clerk-instance>/.well-known/jwks.json`. The backend verifies Clerk JWTs against that JWKS and fails closed if it is missing. The backend also requires `GEMINI_API_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, and MinIO credentials; those are enforced at Compose render time.
- `NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL` and `NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL` should remain `/projects`.
- Leave `NEXT_PUBLIC_DOCS_URL` empty to hide the docs button; the backend disables `/docs` when `DEBUG=false`.
- `GEMINI_API_KEY` is required for embeddings; use a newly rotated key. Keep `GEMINI_MODEL=gemini-3.8-flash` (the older `gemini-2.5-flash` is retired) and `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`.
- Keep `EMBEDDING_DIMENSION=768`. It controls both the pgvector column and Gemini embedding output dimensionality; changing it after data exists requires a migration and re-embedding.
- `OPENROUTER_MODELS` and `OPENROUTER_VISION_MODELS` contain the ordered fallback lists and end with `openrouter/free`. Keep them unless you deliberately choose different models. `OPENROUTER_MODEL` and `OPENROUTER_VISION_MODEL` are legacy single-model overrides and should stay empty.
- `LLM_PROVIDER_ORDER` defaults to `["deepseek","openrouter","gemini"]`. Ollama is intentionally excluded, and `OLLAMA_BASE_URL` is empty, which disables it even if it were added to the order. To use Ollama later, set a reachable `OLLAMA_BASE_URL` and add `ollama` to the order. `DEEPSEEK_API_KEY` and `OPENROUTER_API_KEY` are optional because Gemini can serve as the final chat fallback; rotate/use them if you want the full chain.
- `VISION_BASE_URL` is empty by default, disabling the Ollama-based Figma image OCR path. Figma REST extraction via `FIGMA_ACCESS_TOKEN` still works. Set both `VISION_BASE_URL` and `VISION_MODEL` only when providing a reachable vision endpoint.
- Optional tuning values (timeouts, token limits, retrieval sizes, heartbeat/cooldown) have the defaults shown in `.env.prod.example` and are passed explicitly by `docker-compose.prod.yml`. Existing `.env.prod` files can omit them, but copying the newer template values keeps overrides explicit.
- Use URL-safe passwords for `POSTGRES_PASSWORD` and `REDIS_PASSWORD` (letters, digits, `-`, `_`) because they are embedded in service URLs.
- Use a random `MINIO_ROOT_PASSWORD` of at least 8 characters.
- `OPENROUTER_SITE_URL` should be `https://product-manager.hsiapp.is`.

Validate the rendered configuration quietly so secret values are not printed, and check for leftover template placeholders:

```bash
export COMPOSE_ENV_FILE=.env.prod
if grep -q 'CHANGE_ME' "$COMPOSE_ENV_FILE"; then echo "ERROR: CHANGE_ME placeholders remain"; fi
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml config -q && echo "compose config ok"
```

## 3. Build and upload a deployment ZIP from your workstation

Run the following from the project root on your workstation (PowerShell). It stages only deployable source files and excludes local secrets, uploads, dependencies, caches, and build output:

```powershell
$Release = "synapse-ai-prod-$(Get-Date -Format yyyyMMdd-HHmmss)"
$Stage = Join-Path $env:TEMP $Release
$Zip = Join-Path (Get-Location) "$Release.zip"

if (Test-Path -LiteralPath $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force }
New-Item -ItemType Directory -Path $Stage | Out-Null

robocopy . $Stage /E /NFL /NDL /NJH /NJS /NP `
  /XD ".git" "backend\uploads" "backend\venv" "backend\.venv" "backend\env" "backend\__pycache__" "backend\.pytest_cache" "backend\.mypy_cache" "backend\.ruff_cache" "frontend\node_modules" "frontend\.next" "__pycache__" `
  /XF ".env.prod" ".env.prod.local" ".env.prod.bak" "backend\.env" "frontend\.env.local" "frontend\.env.production.local" "frontend\.env.development.local" "*.pyc" "*.pyo" "*.log" "*.zip"

if ($LASTEXITCODE -ge 8) { throw "robocopy failed with exit code $LASTEXITCODE" }

$forbidden = @(".env.prod", "backend\.env", "frontend\.env.local", "backend\uploads")
foreach ($item in $forbidden) {
  if (Test-Path -LiteralPath (Join-Path $Stage $item)) { throw "Forbidden file/folder staged: $item" }
}

Compress-Archive -Path (Join-Path $Stage "*") -DestinationPath $Zip -CompressionLevel Optimal
```

The ZIP must contain `docker-compose.prod.yml`, `backend/` (without local `.env`, uploads, virtualenv, or caches), `frontend/` (without `node_modules`, `.next`, or local env files), `deploy/`, `.env.prod.example`, and `DEPLOYMENT.md`.

Upload it to the VPS:

```powershell
scp .\synapse-ai-prod-*.zip <vps-user>@<vps-host>:/opt/synapse-ai/
```

On the VPS, extract into a release directory and sync it into `/opt/synapse-ai` while protecting `.env.prod`, local env files, and uploads:

```bash
cd /opt/synapse-ai
ZIP=$(ls -t synapse-ai-prod-*.zip | head -n 1)
sha256sum "$ZIP"
TS=$(date +%Y%m%d-%H%M%S)
RELEASE="/opt/synapse-ai-releases/$TS"
mkdir -p "$RELEASE"
unzip -q "$ZIP" -d "$RELEASE"

if [ ! -f /opt/synapse-ai/.env.prod ]; then
  cp "$RELEASE/.env.prod.example" /opt/synapse-ai/.env.prod
  chmod 600 /opt/synapse-ai/.env.prod
  echo "Edit /opt/synapse-ai/.env.prod before continuing"
fi

rsync -a --delete \
  --exclude '.env.prod' --exclude '.env.prod.*' \
  --exclude 'backend/.env' --exclude 'frontend/.env.local' \
  --exclude 'backend/uploads/' \
  "$RELEASE/" /opt/synapse-ai/
```

Never use `rsync --delete-excluded` or `docker compose down -v`. The excluded production env file, named database/MinIO/Redis volumes, and uploads volume must survive every update.

## 4. Build and start the stack

```bash
cd /opt/synapse-ai
export COMPOSE_ENV_FILE=.env.prod
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml build
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml up -d
```

Startup order is handled by health checks and dependencies:

1. PostgreSQL, Redis, and MinIO become healthy.
2. `minio-init` creates the private bucket and removes anonymous access.
3. `migrate` runs `alembic upgrade head` (including the provider/model columns and restored retrieval indexes).
4. Backend and Celery worker start; the worker consumes only the `ingestion` queue.
5. Frontend starts and is published on `127.0.0.1:3001`.

Check status and wait for all health checks:

```bash
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml ps
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml logs -f migrate backend worker frontend
```

The current migration head should be `006_restore_chunks_indexes`:

```bash
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml exec backend alembic current
```

Network/outbound expectations:

- `synapse_prod_edge` is a normal outbound bridge; only `frontend`, `backend`, and `worker` attach to it.
- `synapse_prod_data` is internal; Postgres, Redis, and MinIO attach only to it.
- `backend` and `worker` attach to both networks so they can reach private services and external AI/ingestion APIs.

## 5. Configure host Nginx and TLS

The host Nginx already owns ports `80`, `443`, and `1935`. Do not stop it and do not map those ports from Docker. Do not modify the existing `live-stream.hsiapp.is` server block.

1. Obtain a certificate for `product-manager.hsiapp.is` using the existing Nginx/Certbot workflow. If you use `certbot --nginx`, first make sure this hostname's HTTP server block is valid; if you use `--webroot`, point it at the existing webroot.
2. Copy `deploy/nginx/synapse-ai.conf.example` to the host Nginx site config (for example `/etc/nginx/sites-available/synapse-ai`), verify `product-manager.hsiapp.is` and the certificate paths, and enable the site.
3. Validate and reload without stopping Nginx:

   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   ```

The example config allows `55m` request bodies (matching the frontend's 50 MB limit) and disables proxy buffering for SSE chat streaming.

## 6. Verify the deployment

From the VPS:

```bash
cd /opt/synapse-ai
export COMPOSE_ENV_FILE=.env.prod
curl -fsS http://127.0.0.1:3001/ >/dev/null && echo "frontend ok"
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml exec backend \
  curl -fsS http://localhost:8000/health
```

`/api/v1/*` is rewritten by Next.js to the backend; the backend's own `/health` endpoint stays internal and can be checked from inside the backend container. `GET /api/v1/health/llm` requires a valid Clerk bearer token and returns only sanitized provider status.

Verify outbound internet access from both containers that need it:

```bash
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml exec backend \
  python -c "import urllib.request; urllib.request.urlopen('https://openrouter.ai/api/v1/models', timeout=10); print('backend outbound ok')"
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml exec worker \
  python -c "import urllib.request; urllib.request.urlopen('https://openrouter.ai/api/v1/models', timeout=10); print('worker outbound ok')"
```

Verify through the public HTTPS URL:

- Sign-in and redirect to `/projects` work with the production Clerk instance.
- A PDF/DOCX/image upload completes and ingestion finishes (check worker logs).
- Image/PDF previews and the Download button work; a Figma snapshot is fetched through the authenticated storage path and renders.
- A chat response streams token-by-token and shows the provider/model badge.
- Reloading the project page preserves the assistant message provider/model badge.
- Unauthenticated API requests are rejected, including `GET /api/v1/storage/<key>`; another user cannot request your stored object.
- Adding `http://127.0.0.1:9000/` as a URL source is rejected with HTTP 400.
- With `DEBUG=false`, a missing `CLERK_JWKS_URL` fails closed instead of creating a dev user.

## 7. Backups

Back up PostgreSQL, MinIO data, the shared uploads volume, and `.env.prod` on a schedule. Example manual commands:

```bash
mkdir -p /opt/synapse-backups

docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > "/opt/synapse-backups/postgres-$(date +%F-%H%M).sql"

docker run --rm \
  -v synapse_prod_minio_data:/data:ro \
  -v /opt/synapse-backups:/backup \
  alpine tar czf "/backup/minio-$(date +%F-%H%M).tar.gz" -C /data .

docker run --rm \
  -v synapse_prod_uploads:/data:ro \
  -v /opt/synapse-backups:/backup \
  alpine tar czf "/backup/uploads-$(date +%F-%H%M).tar.gz" -C /data .

cp -a /opt/synapse-ai/.env.prod "/opt/synapse-backups/env.prod-$(date +%F-%H%M).bak"
chmod 600 /opt/synapse-backups/env.prod-*.bak
```

Restore into a non-production stack and test before relying on these backups. Named volumes are not removed by `docker compose down`; never run `docker compose down -v`.

## 8. Updating the deployment

1. Create and upload a new deployment ZIP using section 3.
2. Back up PostgreSQL, MinIO, uploads, and `.env.prod` using section 7.
3. Tag the currently running images for rollback before building:

   ```bash
   cd /opt/synapse-ai
   export COMPOSE_ENV_FILE=.env.prod
   TS=$(date +%Y%m%d-%H%M%S)
   docker image tag synapse-ai-backend:prod "synapse-ai-backend:rollback-$TS" 2>/dev/null || true
   docker image tag synapse-ai-frontend:prod "synapse-ai-frontend:rollback-$TS" 2>/dev/null || true
   ```

4. Extract and sync the new ZIP as shown in section 3. The existing `.env.prod`, named volumes, and uploads are preserved.
5. Build and start:

   ```bash
   docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml build
   docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml up -d
   docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml ps
   ```

`migrate` runs automatically before the new backend/worker start. Named Postgres/Redis/MinIO/uploads volumes persist across image rebuilds.

### Rollback

Keep at least the previous extracted release directory and the rollback image tags. To roll back application code:

```bash
cd /opt/synapse-ai
export COMPOSE_ENV_FILE=.env.prod
# Choose the previous release directory and its saved TS tag.
PREVIOUS_RELEASE=/opt/synapse-ai-releases/<previous-ts>
BACKEND_ROLLBACK_TAG=<previous-ts>
FRONTEND_ROLLBACK_TAG=<previous-ts>
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml down
rsync -a --delete \
  --exclude '.env.prod' --exclude '.env.prod.*' \
  --exclude 'backend/.env' --exclude 'frontend/.env.local' \
  --exclude 'backend/uploads/' \
  "$PREVIOUS_RELEASE/" /opt/synapse-ai/
docker image tag "synapse-ai-backend:rollback-$BACKEND_ROLLBACK_TAG" synapse-ai-backend:prod
docker image tag "synapse-ai-frontend:rollback-$FRONTEND_ROLLBACK_TAG" synapse-ai-frontend:prod
docker compose --env-file "$COMPOSE_ENV_FILE" -f docker-compose.prod.yml up -d --no-build
```

`docker compose down` without `-v` keeps the named database, Redis, MinIO, and uploads volumes. If the failed release applied an incompatible database migration, restore the PostgreSQL backup from before the update (and, if needed, the MinIO/uploads backups) before starting the previous release. Always verify health checks after rollback.

## 9. Known limitations and pre-launch checks

- **Storage access:** `GET /api/v1/storage/{object_key}` now requires Clerk authentication and verifies that the object belongs to the current user. Uploaded previews/downloads and Figma snapshots are fetched with the bearer token into browser object URLs; do not make MinIO public or add anonymous bucket access.
- **SSRF:** URL ingestion accepts only public HTTP(S) URLs on ports `80`/`443`; DNS and each redirect hop are validated against loopback, private, link-local, reserved, and CGNAT ranges, and response size is capped. Keep this validation in place if adding new user-controlled fetch features.
- **Health diagnostics:** `/health` returns only status/version. `/api/v1/health/llm` requires authentication and returns sanitized provider status without base URLs, model lists, or raw provider errors.
- **Clerk secret handling:** `CLERK_SECRET_KEY` is passed only to the frontend runtime environment, not baked into build args. `NEXT_PUBLIC_*` values are baked at build time, so rebuild after changing them. Keep the publishable key, secret key, and JWKS from the same production Clerk application.
- **Next.js rewrites:** `BACKEND_URL` is a build-time value in the frontend image (`http://backend:8000`). Changing the backend service name requires a frontend rebuild.
- **Figma:** The Figma Desktop MCP bridge is local-only and unavailable in containers. Use `FIGMA_ACCESS_TOKEN` and the REST path; image-node OCR is disabled while `VISION_BASE_URL` is empty.
- **Ollama:** Not part of the production provider order and disabled while `OLLAMA_BASE_URL` is empty. Do not rely on the ngrok tunnel in production.
- **Embedding dimension:** Production templates use `GEMINI_EMBEDDING_MODEL=gemini-embedding-001` with `EMBEDDING_DIMENSION=768`, matching the migration/model and embedding service. Do not change the dimension after data exists without migrating the column and re-embedding.
- **Gemini model:** Templates use the supported `gemini-3.8-flash` chat model. `gemini-2.5-flash` is retired and must not be restored.
- **Local development:** `docker-compose.yml`, `backend/.env`, and `frontend/.env.local` remain unchanged for local work. Production files use separate names and a separate Compose project.
- **Git state:** This guide and the added production files do not remove secrets or uploads already committed to Git. Rotate credentials and ensure those files are excluded from deployment ZIPs before launch.
