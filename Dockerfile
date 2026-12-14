FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build:private && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/private-dist ./private-dist
COPY package.json db-export.mjs private-server.mjs ./
COPY src/lib/collectionSlug.js src/lib/searchQuery.js ./src/lib/
ENV PORT=4173 BIND_HOST=0.0.0.0 PRIVATE_DATA_DIR=/data DB_SSL_CA=/certs/global-bundle.pem
USER node
EXPOSE 4173
CMD ["node", "private-server.mjs"]
