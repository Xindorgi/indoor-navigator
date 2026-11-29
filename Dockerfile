FROM node:22-alpine
WORKDIR /app
COPY data/buildings ./data/buildings
COPY scripts ./scripts
RUN node scripts/check.mjs
COPY web ./web
EXPOSE 8080
CMD ["node", "scripts/server.mjs"]
