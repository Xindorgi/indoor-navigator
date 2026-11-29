FROM node:22-alpine
WORKDIR /app
COPY data/buildings ./data/buildings
COPY scripts ./scripts
COPY src ./src
RUN node scripts/check.mjs
RUN node scripts/audit.mjs
COPY web ./web
EXPOSE 8080
CMD ["node", "src/server/server.mjs"]
