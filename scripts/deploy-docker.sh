#!/usr/bin/env bash
# Deploya AnaReiki en el VPS de Hetzner (corre EN el host, por SSH desde GitHub Actions).
# Mismo esquema que OtraRondaMas (scripts/deploy-docker.sh):
#
#   1. Checkout limpio del commit en /opt/anareiki-build-<sha>
#      (/infra/projects/0008-anareiki tiene los .env y el worker de transcode: no se toca
#      hasta el final, y solo con fast-forward).
#   2. Build de la imagen 0008-anareiki-web:<sha>.
#   3. Prueba de arranque: la imagen nueva corre aislada (sin puertos) con el env real y
#      tiene que responder /api/health 200 antes de tocar producción.
#   4. Swap: la imagen que corre pasa a :previous, la nueva a :latest y se recrea solo
#      el servicio `web` (--no-deps). Si no queda healthy, vuelve a :previous y falla.
#   5. Limpieza: borra el directorio de build y deja solo las últimas 3 imágenes por sha.
#
# Uso: deploy-docker.sh <git-sha>
set -Eeuo pipefail

SHA="${1:?uso: deploy-docker.sh <git-sha>}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "sha inválido: $SHA" >&2; exit 2; }

REPO_URL="https://github.com/fmonfasani/AnaReiki.git"
APP_DIR="/infra/projects/0008-anareiki"
BUILD_DIR="/opt/anareiki-build-${SHA}"
IMAGE="0008-anareiki-web"
CONTAINER="anareiki-web"
CHECK="anareiki-web-check-${SHA:0:12}"
NETWORK="anareiki-network"
ENV_FILE="${APP_DIR}/.env.production"

log() { echo "[deploy $(date -u +%H:%M:%S)] $*"; }

cleanup() {
  docker rm -f "$CHECK" >/dev/null 2>&1 || true
  rm -rf "$BUILD_DIR"
}
trap cleanup EXIT

wait_healthy() { # <container> <segundos>
  local name="$1" deadline=$((SECONDS + $2)) status
  while ((SECONDS < deadline)); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$name" 2>/dev/null || echo missing)"
    [[ "$status" == "healthy" ]] && return 0
    [[ "$status" == "exited" || "$status" == "dead" || "$status" == "missing" ]] && return 1
    sleep 3
  done
  return 1
}

[[ -f "$ENV_FILE" ]] || { echo "falta $ENV_FILE" >&2; exit 1; }

# 1. Checkout limpio
log "checkout ${SHA:0:12}"
rm -rf "$BUILD_DIR"
git clone -q "$REPO_URL" "$BUILD_DIR"
git -C "$BUILD_DIR" checkout -q "$SHA"
# El build de Next necesita las NEXT_PUBLIC_* en tiempo de build (el Dockerfile copia el contexto).
install -m 600 "$ENV_FILE" "$BUILD_DIR/.env.production"

# 2. Build
log "build ${IMAGE}:${SHA:0:12}"
docker build -q -t "${IMAGE}:${SHA}" "$BUILD_DIR" >/dev/null

# 3. Prueba de arranque aislada
log "prueba de arranque aislada"
docker rm -f "$CHECK" >/dev/null 2>&1 || true
docker run -d --name "$CHECK" --network "$NETWORK" --env-file "$ENV_FILE" \
  --health-cmd "wget -q --spider http://127.0.0.1:3000/api/health || exit 1" \
  --health-interval 3s --health-retries 20 --health-start-period 5s \
  "${IMAGE}:${SHA}" >/dev/null
if ! wait_healthy "$CHECK" 90; then
  log "la imagen nueva NO arrancó; producción no se tocó. Logs:"
  docker logs --tail 50 "$CHECK" || true
  exit 1
fi
docker rm -f "$CHECK" >/dev/null
log "prueba OK"

# 4. Swap con rollback
if docker image inspect "${IMAGE}:latest" >/dev/null 2>&1; then
  docker tag "${IMAGE}:latest" "${IMAGE}:previous"
fi
docker tag "${IMAGE}:${SHA}" "${IMAGE}:latest"

# Mantener el checkout del VPS en el mismo commit (compose, nginx). Solo fast-forward:
# si alguien cambió archivos versionados a mano, el deploy falla en vez de pisarlos.
git -C "$APP_DIR" fetch -q origin
git -C "$APP_DIR" merge -q --ff-only "$SHA"

log "recreando ${CONTAINER}"
cd "$APP_DIR"
docker compose up -d --no-deps --no-build --force-recreate web
if ! wait_healthy "$CONTAINER" 120; then
  log "producción NO quedó healthy → rollback a :previous"
  docker logs --tail 50 "$CONTAINER" || true
  if docker image inspect "${IMAGE}:previous" >/dev/null 2>&1; then
    docker tag "${IMAGE}:previous" "${IMAGE}:latest"
    docker compose up -d --no-deps --no-build --force-recreate web
    wait_healthy "$CONTAINER" 120 && log "rollback OK" || log "ATENCIÓN: el rollback tampoco quedó healthy"
  fi
  exit 1
fi

# 5. Limpieza: últimas 3 imágenes por sha
docker images "$IMAGE" --format '{{.Tag}} {{.CreatedAt}}' \
  | awk '$1 ~ /^[0-9a-f]{40}$/' | sort -k2 -r | tail -n +4 | awk '{print $1}' \
  | xargs -r -I{} docker rmi "${IMAGE}:{}" >/dev/null 2>&1 || true

log "deploy OK: ${SHA:0:12} en producción"
