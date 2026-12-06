FROM node:24-alpine
WORKDIR /app
COPY package.json willka.js ./
COPY src ./src
COPY assets/willkacoin-logo-256.png ./assets/
COPY site/wallet/tocapu-art.js ./site/wallet/
ENV WKA_HOST=0.0.0.0 WKA_PORT=3001 WKA_DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3001
CMD ["node", "willka.js", "nodo"]
