# OpenApply — developer helpers.
#
#   make            install dependencies (the default goal; same as `make install`)
#   make dev        free this project's own ports, then run the dashboard on the network (0.0.0.0)
#   make kill       stop whatever this project left listening on its own ports
#   make cert       issue a Tailscale TLS cert for TS_NAME into .certs/ (see README)
#   make serve      let Tailscale terminate TLS in front of the dashboard (needs tailscale)
#
# "Our own" ports are the dashboard (OPENAPPLY_PORT, default 4646) and the CDP
# debugging port OpenApply's Playwright browser listens on (OPENAPPLY_CDP_PORT,
# default 9333). Set either variable in the environment to override.
#
# TLS is opt-in. `make cert TS_NAME=<machine>.tailnet.ts.net` writes a Let's Encrypt
# cert for your tailnet name into .certs/, then `make dev TS_NAME=<machine>.tailnet.ts.net`
# serves the dashboard over https (or point OPENAPPLY_TLS_CERT / OPENAPPLY_TLS_KEY at a
# cert and key yourself). See the README's Tailscale section.

DASH_PORT ?= $(or $(OPENAPPLY_PORT),4646)
CDP_PORT  ?= $(or $(OPENAPPLY_CDP_PORT),9333)
PORTS     := $(DASH_PORT) $(CDP_PORT)

# Tailscale TLS. TS_NAME is this machine's tailnet name; `make cert` writes the cert into CERTS.
TS_NAME   ?=
CERTS     ?= .certs
TLS_CERT  ?= $(if $(TS_NAME),$(CERTS)/$(TS_NAME).crt,$(OPENAPPLY_TLS_CERT))
TLS_KEY   ?= $(if $(TS_NAME),$(CERTS)/$(TS_NAME).key,$(OPENAPPLY_TLS_KEY))

.DEFAULT_GOAL := install
.PHONY: install dev kill cert serve

install:
	npm install

# Free our ports first so the dashboard can always bind. OPENAPPLY_BIND defaults to 0.0.0.0 so a phone on the same
# Wi-Fi or Tailnet reaches it (the CLI prints the LAN address). TLS_CERT/TLS_KEY add https when set (see `make cert`).
dev: kill
	OPENAPPLY_BIND=$(or $(OPENAPPLY_BIND),0.0.0.0) \
	OPENAPPLY_TLS_CERT=$(TLS_CERT) OPENAPPLY_TLS_KEY=$(TLS_KEY) \
	npm run cli -- ui $(DASH_PORT)

# Kill only listeners on our own ports; nothing else is touched.
kill:
	@for port in $(PORTS); do \
		pids=$$(lsof -tiTCP:$$port -sTCP:LISTEN 2>/dev/null || true); \
		if [ -n "$$pids" ]; then \
			echo "freeing port $$port (pid $$pids)"; \
			kill $$pids 2>/dev/null || true; \
		fi; \
	done

# A Let's Encrypt cert for this machine's tailnet name (needs the tailscale CLI; see `tailscale status`).
cert:
	@test -n "$(TS_NAME)" || { echo "Set TS_NAME=<machine>.tailnet.ts.net (see: tailscale status)"; exit 1; }
	mkdir -p $(CERTS)
	tailscale cert --cert-file=$(CERTS)/$(TS_NAME).crt --key-file=$(CERTS)/$(TS_NAME).key $(TS_NAME)

# Alternative to the dashboard's own https: Tailscale holds the cert and proxies to the dashboard's port.
serve:
	tailscale serve --bg $(DASH_PORT)
	@echo "https://<this-machine>.tailnet.ts.net/ now proxies to 127.0.0.1:$(DASH_PORT)"
