# Multi-stage build: compile TypeScript with dev deps, then ship only dist/ and prod deps.
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# The default home of the database. Mount a volume here, or it's lost with the container.
RUN mkdir data && chown node:node data

USER node
# Run node directly (not `npm start`) so the host's SIGTERM reaches the bot.
CMD ["node", "dist/index.js"]
