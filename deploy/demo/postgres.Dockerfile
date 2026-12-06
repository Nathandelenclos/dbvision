FROM postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71

RUN apk upgrade --no-cache && rm -f /usr/local/bin/gosu

USER 999:999
