FROM node:24-alpine
WORKDIR /app
COPY services/orders/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY orders.mjs http.mjs store.mjs lifecycle.ts ./
USER node
ENV BIND=0.0.0.0
CMD ["node", "orders.mjs"]
