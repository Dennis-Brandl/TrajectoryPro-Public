# Copyright 2026 Dennis L. Brandl
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

# The Buzz service. Build context: the repository root (see the root .dockerignore).
# Started by MissionDesigner/docker-compose.buzz.yml; see DOCKER-README.md, "Buzz (optional)".
FROM node:24-alpine
WORKDIR /app

COPY MissionBuzz/package.json MissionBuzz/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY MissionBuzz/tsconfig.json ./
COPY MissionBuzz/src ./src

RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
  && mkdir -p /data && chown -R appuser:appgroup /app /data
USER appuser

# Inside a container the service must listen on every address; nothing publishes its port.
ENV NODE_ENV=production BUZZ_HOST=0.0.0.0 BUZZ_DATA_DIR=/data
EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8787/health || exit 1

CMD ["node_modules/.bin/tsx", "src/server.ts"]
