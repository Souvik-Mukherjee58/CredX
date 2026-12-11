# credx-web image: static Vite build served by unprivileged nginx (non-root, port 8080).
FROM node:22.23.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @credx/web --include-workspace-root=false --ignore-scripts
COPY packages/contracts ./packages/contracts
COPY apps/web ./apps/web
ARG VITE_API_BASE_PATH=/api/v1
RUN cd apps/web && npx vite build

FROM nginxinc/nginx-unprivileged:1.28.0-alpine
COPY apps/web/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
