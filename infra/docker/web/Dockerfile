FROM node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/domain/package.json packages/domain/package.json
RUN npm ci --ignore-scripts
COPY apps/web apps/web
COPY packages/domain/src/display-labels.mjs packages/domain/src/display-labels.mjs
COPY packages/domain/src/filter-presets.mjs packages/domain/src/filter-presets.mjs
COPY packages/domain/src/links.mjs packages/domain/src/links.mjs
ARG AXEL_SHARE_ORIGIN
RUN npm run build:web
FROM nginx:stable-alpine@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949
COPY infra/docker/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY infra/docker/web/axel-site.conf /etc/nginx/axel-site.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 3000
