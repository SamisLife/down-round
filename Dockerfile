FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data TRUST_PROXY=1 PORT=8787
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /data && chown node /data
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY public/data/20th.bin ./public/data/20th.bin
USER node
VOLUME /data
EXPOSE 8787
CMD ["node", "server/index.ts"]
