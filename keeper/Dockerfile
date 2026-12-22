FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY abi ./abi
COPY src ./src
ENV DATA_DIR=/data
CMD ["npx", "tsx", "src/main.ts"]
