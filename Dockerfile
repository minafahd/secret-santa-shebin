FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3456
ENV PORT=3456
CMD ["node", "server/index.js"]
