FROM node:24-alpine
WORKDIR /app
COPY services/catalog/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY catalog.mjs catalog.json http.mjs mongo-connect.mjs ./
USER node
ENV BIND=0.0.0.0
CMD ["node", "catalog.mjs"]
