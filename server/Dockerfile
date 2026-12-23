FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY scripts ./scripts
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
CMD ["node", "src/server.js"]
