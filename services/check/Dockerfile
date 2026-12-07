FROM node:24-alpine
WORKDIR /app
COPY services/check/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY test.mjs ./
COPY public/operations.mjs ./public/
COPY deploy/docker-check.mjs ./deploy/
USER node
ENV BIND=0.0.0.0
CMD ["node", "test.mjs"]
