FROM node:24-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
# The dependencies' patches, which installing applies.
COPY patches patches
COPY apps/core/package.json apps/core/package.json
# The shell, which the core serves wall displays, and the brand's files it
# shows.
COPY apps/client/package.json apps/client/package.json
COPY assets/brand/package.json assets/brand/package.json
COPY packages/app-sdk/package.json packages/app-sdk/package.json
# The app SDK's command shim, which pnpm links when it installs.
COPY packages/app-sdk/bin packages/app-sdk/bin
COPY packages/app-testkit/package.json packages/app-testkit/package.json
COPY packages/auth-protocol/package.json packages/auth-protocol/package.json
COPY packages/mcp/package.json packages/mcp/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
# Catalog apps' pages import it, and it builds them and the kit they import,
# with the command shim pnpm links when it installs.
COPY packages/ui-sdk/package.json packages/ui-sdk/package.json
COPY packages/ui-sdk/bin packages/ui-sdk/bin
# The catalog apps the image ships, one line each.
COPY catalog/apps/apple-home-devices/package.json catalog/apps/apple-home-devices/package.json
COPY catalog/apps/assistant/package.json catalog/apps/assistant/package.json
COPY catalog/apps/energy/package.json catalog/apps/energy/package.json
COPY catalog/apps/esphome/package.json catalog/apps/esphome/package.json
COPY catalog/apps/matter/package.json catalog/apps/matter/package.json
COPY catalog/apps/moods/package.json catalog/apps/moods/package.json
COPY catalog/apps/natural-light/package.json catalog/apps/natural-light/package.json
COPY catalog/apps/ollama/package.json catalog/apps/ollama/package.json
COPY catalog/apps/shelly/package.json catalog/apps/shelly/package.json
COPY catalog/apps/weather/package.json catalog/apps/weather/package.json
COPY catalog/apps/zigbee/package.json catalog/apps/zigbee/package.json
RUN pnpm install --filter @meetsanctum/core... --filter @meetsanctum/client... --filter "{./catalog/apps/**}..." --frozen-lockfile

FROM deps AS build
COPY packages/typescript-config packages/typescript-config
COPY packages/app-sdk packages/app-sdk
COPY packages/app-testkit packages/app-testkit
COPY packages/auth-protocol packages/auth-protocol
COPY packages/mcp packages/mcp
COPY packages/ui-sdk packages/ui-sdk
COPY apps/core apps/core
COPY catalog/apps catalog/apps
COPY assets/brand assets/brand
COPY apps/client apps/client
RUN pnpm --filter @meetsanctum/core... --filter "{./catalog/apps/**}..." build
# The shell wall displays load from the display port, with a gzip copy of
# each file that compresses, so a slow display loads it once and loads less.
# The packages it imports were built above.
ARG SANCTUM_VERSION=dev
RUN VITE_SANCTUM_VERSION="$SANCTUM_VERSION" pnpm --filter @meetsanctum/client exec vite build --outDir /client --emptyOutDir \
 && find /client -type f \( -name '*.html' -o -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' -o -name '*.webmanifest' \) \
      -exec sh -c 'for file; do gzip -9 -c "$file" > "$file.gz"; done' sh {} +
RUN pnpm --filter @meetsanctum/core deploy --prod --legacy /out
# Load the cues from the deployed layout the runtime uses.
RUN node --input-type=module -e 'import { readChime } from "/out/dist/speech/chimes.js"; readChime("success"); readChime("error");'
# The kit: React and ui-sdk as the modules apps' pages import, built with
# this image, so a home's kit is the one its core came with.
RUN cp -R packages/ui-sdk/dist/kit /out/kit
# The shell, built above, beside it.
RUN mv /client /out/client
# Catalog apps are Sanctum's own, which the manager stages from here for the
# core to run apart, each with the official origin; the core reads only their
# ids here. Each stands alone, with its own production dependencies and its own
# copy of the app SDK, since the manager stages it apart from this image. pnpm's own record goes: it holds this build's time, and
# an app that hasn't changed must come out the same. So does its link from a
# package back to this stage's workspace, which is nothing once built and which
# Docker refuses to unpack.
RUN set -e; for app in catalog/apps/*/; do \
      out="/out/catalog/official/$(basename "$app")"; \
      pnpm --filter "./${app%/}" deploy --prod --legacy "$out"; \
      rm "$out/node_modules/.modules.yaml"; \
      find "$out" -type l | while read -r link; do \
        case "$(realpath "$link" 2>/dev/null)" in "$out"/*) ;; *) rm "$link" ;; esac; \
      done; \
    done

FROM node:24-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS runtime
ARG SANCTUM_VERSION=dev
ENV NODE_ENV=production \
    SANCTUM_VERSION=$SANCTUM_VERSION \
    CORE_HOST=0.0.0.0 \
    CORE_PORT=4100 \
    CORE_DATA_DIR=/data \
    CORE_OFFICIAL_APPS_DIR=/app/catalog/official \
    CORE_MANAGER_SOCKET=/run/sanctum/manager.sock
LABEL sanctum.service="core" \
      org.opencontainers.image.title="sanctum-core" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version=$SANCTUM_VERSION
WORKDIR /app
COPY --from=build /out ./
COPY LICENSE ./
EXPOSE 4100
CMD ["node", "dist/index.js"]
