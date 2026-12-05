FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js db.js schema.sql schema.pg.sql ./
COPY public/ ./public/
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
