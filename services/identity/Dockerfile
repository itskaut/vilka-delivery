FROM node:24-alpine
WORKDIR /app
COPY services/identity/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY identity.mjs identity-routes.mjs identity-store.mjs request-policy.mjs http.mjs mongo-connect.mjs ./
USER node
ENV BIND=0.0.0.0
CMD ["node", "identity.mjs"]
