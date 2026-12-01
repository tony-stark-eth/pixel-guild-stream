FROM mcr.microsoft.com/playwright:v1.55.0-noble
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg pulseaudio pulseaudio-utils xvfb x11-utils procps curl \
 && apt-get clean && find /var/lib/apt/lists -type f -delete
WORKDIR /app
COPY web/dist ./web/dist
COPY stream/serve.mjs stream/entrypoint.sh ./stream/
RUN chmod +x stream/entrypoint.sh && mkdir -p /out && chown pwuser /out
USER pwuser
ENV HOME=/home/pwuser
ENTRYPOINT ["/app/stream/entrypoint.sh"]
