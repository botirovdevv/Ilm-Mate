# postgres:16-alpine + pgvector, compiled on the same Alpine (musl) base so the
# existing ilm-mate-pgdata volume keeps identical collation behaviour.
FROM postgres:16-alpine
ARG PGVECTOR_VERSION=v0.8.0
RUN apk add --no-cache --virtual .build-deps git build-base \
 && git clone --depth 1 --branch "$PGVECTOR_VERSION" https://github.com/pgvector/pgvector /tmp/pgvector \
 && make -C /tmp/pgvector with_llvm=no \
 && make -C /tmp/pgvector with_llvm=no install \
 && rm -rf /tmp/pgvector \
 && apk del .build-deps
