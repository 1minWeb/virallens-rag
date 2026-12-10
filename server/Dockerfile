FROM node:20-bookworm-slim

# better-sqlite3 is a native module — needs a toolchain to build.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server/package*.json ./
RUN npm install
COPY server/ ./
RUN npm run build

ENV PORT=4000
EXPOSE 4000
CMD ["node", "dist/index.js"]
