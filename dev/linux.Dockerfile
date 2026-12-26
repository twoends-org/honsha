# The Linux that the plugin's tests run in from a machine that is not Linux: `dev/linux.ts` builds it, once for each text
# of this file. What it holds is held as the pipeline holds it: the scanners are those of `.github/workflows/check.yml`, at
# one version and by the digest of their files, and the image that it is made from is named by its digest too.
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

RUN apt-get update \
 && apt-get install --yes --no-install-recommends ca-certificates curl git \
 && rm -rf /var/lib/apt/lists/*

RUN cd /tmp \
 && curl --fail --silent --show-error --location --output gitleaks.tar.gz \
      https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz \
 && curl --fail --silent --show-error --location --output osv-scanner \
      https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_linux_amd64 \
 && echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  gitleaks.tar.gz" | sha256sum --check \
 && echo "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8  osv-scanner" | sha256sum --check \
 && tar --extract --gzip --file gitleaks.tar.gz --directory /usr/local/bin gitleaks \
 && install --mode 755 osv-scanner /usr/local/bin/osv-scanner \
 && rm gitleaks.tar.gz osv-scanner

# The repository of the machine is mounted here, and belongs to another user than the one that reads it.
RUN git config --system --add safe.directory /repository

USER node
WORKDIR /home/node
