#
# --- Base Node Image ---
FROM node:24-alpine AS base

WORKDIR /src

# Copy package.json first to benefit from layer caching
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
# Copy production node_modules aside for later
RUN cp -R node_modules prod_node_modules
# Install remaining dev dependencies
RUN npm ci --ignore-scripts

COPY . /src

# Run all webpack build steps
RUN npm run prepublish && npm run build


#
# --- Production Image ---
FROM node:24-alpine AS release
RUN apk add --no-cache curl
WORKDIR /src

# Copy production node_modules
COPY --from=base /src/prod_node_modules /src/node_modules
COPY --from=base /src/package*.json /src/

# Copy compiled src dirs
COPY --from=base /src/Parse-Dashboard/ /src/Parse-Dashboard/
RUN sed -i 's/parse-dashboard-config.json/conf\/config.json/g' Parse-Dashboard/index.js
# Run as the unprivileged user that ships with the node image
USER node
ENTRYPOINT ["node", "Parse-Dashboard/index.js", "--allowInsecureHTTP"]
