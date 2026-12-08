FROM node:20-alpine
WORKDIR /app
COPY . .
ENV KYANOS_NETWORK=devnet PORT=8545 KYANOS_DATA=/app/data
EXPOSE 8545
VOLUME ["/app/data"]
CMD ["node", "node/server.js"]
