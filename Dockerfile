FROM node:20-alpine
WORKDIR /app

COPY server/package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY server/index.js ./
COPY web/.output/public ./public

ENV PORT=8090
ENV DATA_DIR=/app/data
EXPOSE 8090

CMD ["node", "index.js"]
