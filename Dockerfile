FROM node:24-alpine
ENV NODE_ENV=production CCSTREAM_IN_CONTAINER=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
USER node
CMD ["node","src/cli/main.ts","run","--config","/config/stream.config.yaml"]
