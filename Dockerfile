# syntax=docker/dockerfile:1.7
# Unable: the game and a web server for it in one file, on nothing at all.

FROM --platform=$BUILDPLATFORM node:22-alpine AS game
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json build.mjs ./
COPY tools/server-web.mjs tools/
COPY public public
COPY src src
RUN npm run build && npm run server:web

FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS server
WORKDIR /src
COPY server ./
COPY --from=game /src/server/web ./web
ARG TARGETOS TARGETARCH VERSION=dev
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o /unable .

FROM scratch
ARG VERSION=dev
LABEL org.opencontainers.image.title="Unable" \
      org.opencontainers.image.description="Both engines are gone and the Hudson is right there. A flight simulator of one five-minute flight, with the real radio." \
      org.opencontainers.image.source="https://github.com/au12/Unable" \
      org.opencontainers.image.licenses="MIT AND ODbL-1.0" \
      org.opencontainers.image.version="${VERSION}"
COPY --from=server /unable /unable
USER 65534:65534
ENV PORT=1549
EXPOSE 1549
HEALTHCHECK --interval=60s --timeout=5s --start-period=5s CMD ["/unable", "check"]
ENTRYPOINT ["/unable"]
