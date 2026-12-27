# Seven Cuts: builds the game server and the browser table, then runs them on one port.
#   docker build -t seven-cuts .
#   docker run --rm -p 8787:8787 seven-cuts

FROM debian:trixie-slim AS build
ARG BLOOD_VERSION=0.0.23
# checksums from the release's SHA256SUMS.txt
ARG BLOOD_SHA_X86_64=22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a
ARG BLOOD_SHA_ARM64=d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git clang lld python3 \
    && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    case "$(uname -m)" in \
        x86_64) arch=x86_64; sum="$BLOOD_SHA_X86_64" ;; \
        aarch64) arch=arm64; sum="$BLOOD_SHA_ARM64" ;; \
        *) echo "no Blood build for $(uname -m)"; exit 1 ;; \
    esac; \
    curl -fsSL "https://github.com/anomalyco/blood/releases/download/v${BLOOD_VERSION}/blood-${BLOOD_VERSION}-linux-${arch}.tar.gz" -o /tmp/blood.tar.gz; \
    echo "${sum}  /tmp/blood.tar.gz" | sha256sum -c -; \
    mkdir -p /opt/blood; tar -xzf /tmp/blood.tar.gz -C /opt/blood; rm /tmp/blood.tar.gz
ENV BLOOD=/opt/blood/blood
WORKDIR /src
COPY . .
RUN "$BLOOD" pkg fetch \
    && "$BLOOD" build server.main --release -o out/septica-server \
    && scripts/build-web.sh table table out/web

FROM debian:trixie-slim
RUN useradd --system --no-create-home septica
WORKDIR /app
COPY --from=build /src/out/septica-server /app/septica-server
COPY --from=build /src/out/web /app/web
# listen on every address: inside a container, loopback reaches nobody
ENV SEPTICA_ADDR=any SEPTICA_WEB=/app/web
USER septica
EXPOSE 8787
CMD ["/app/septica-server"]
