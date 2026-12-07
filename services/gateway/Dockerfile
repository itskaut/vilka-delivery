FROM node:24-alpine
WORKDIR /app
COPY services/gateway/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY gateway.mjs http.mjs request-policy.mjs schema.graphql ./
COPY public ./public
USER node
ENV BIND=0.0.0.0
CMD ["node", "gateway.mjs"]
