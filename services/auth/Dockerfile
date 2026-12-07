FROM node:24-alpine
WORKDIR /app
COPY services/auth/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY identity.mjs auth.mjs auth-store.mjs request-policy.mjs http.mjs ./
USER node
ENV BIND=0.0.0.0
CMD ["node", "identity.mjs"]
