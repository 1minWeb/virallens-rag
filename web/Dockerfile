FROM node:20-bookworm-slim

WORKDIR /app
COPY web/package*.json ./
RUN npm install
COPY web/ ./

# The Next server proxies /api/* to the backend container (see next.config.mjs).
ENV API_URL=http://server:4000
RUN npm run build

ENV PORT=3000
EXPOSE 3000
CMD ["npm", "run", "start"]
