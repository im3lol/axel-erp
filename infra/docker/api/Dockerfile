FROM node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/domain/package.json packages/domain/package.json
RUN npm ci --omit=dev --ignore-scripts
COPY apps/api apps/api
COPY packages/domain packages/domain
COPY database database
COPY tools/migration tools/migration
RUN mkdir -p /var/lib/axel/keys /backups && chown -R node:node /var/lib/axel /backups
USER node
EXPOSE 3000
CMD ["node","apps/api/src/server.js"]
