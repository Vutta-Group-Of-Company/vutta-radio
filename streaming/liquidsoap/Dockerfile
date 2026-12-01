FROM savonet/liquidsoap:v2.2.5

USER root
RUN mkdir -p /var/log/liquidsoap /music/playlists /etc/liquidsoap
COPY liquidsoap.liq /etc/liquidsoap/liquidsoap.liq
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 8005 1234
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
