FROM node:20-alpine

WORKDIR /app

# Install dependencies first (separate layer so npm install is cached
# unless package.json changes)
COPY package.json ./
RUN npm install --omit=dev

# Copy source code
COPY src/ ./src/

EXPOSE 4000

CMD ["node", "src/server.js"]
