# OpenApply — developer helpers.
#
#   make            install dependencies (the default goal; same as `make install`)
#   make dev        free this project's own ports, then run the dashboard on the network (0.0.0.0);
#                   with Tailscale installed it also runs `tailscale serve`, so the tailnet name is https
#   make kill       stop whatever this project left listening on its own ports
#   make serve      (re)enable Tailscale https in front of the dashboard
#   make cert       opt-in: fetch a Tailscale TLS cert into .certs/ for the dashboard to serve https itself
#
# "Our own" ports are the dashboard (OPENAPPLY_PORT, default 4646) and the CDP
# debugging port OpenApply's Playwright browser listens on (OPENAPPLY_CDP_PORT,
# default 9333). Set either variable in the environment to override.
#
# https is Tailscale's job, not ours, so `make dev` keeps no cert or key: `tailscale serve`
# terminates TLS for your tailnet name (https://<machine>.tailnet.ts.net/). This needs "HTTPS
# Certificates" enabled once in the Tailscale admin DNS settings; Tailscale fetches and renews
# the cert. Set TS_SERVE=0 to skip it. To have the dashboard serve its own https instead, run
# `make cert TS_NAME=<machine>.tailnet.ts.net` then `make dev TS_NAME=<machine>.tailnet.ts.net`
# (or point OPENAPPLY_TLS_CERT / OPENAPPLY_TLS_KEY at a cert and key yourself). See the README's
# Tailscale section.

DASH_PORT ?= $(or $(OPENAPPLY_PORT),4646)
CDP_PORT  ?= $(or $(OPENAPPLY_CDP_PORT),9333)
PORTS     := $(DASH_PORT) $(CDP_PORT)

# https is Tailscale's: `make dev` runs `tailscale serve` so we keep no cert. Set TS_SERVE=0 to skip it.
TS_SERVE  ?= 1

# Opt-in dashboard-native TLS. TS_NAME is this machine's tailnet name; `make cert` writes the cert into CERTS,
# and `make dev TS_NAME=…` (or OPENAPPLY_TLS_CERT/OPENAPPLY_TLS_KEY) then makes the dashboard serve https itself.
TS_NAME   ?=
CERTS     ?= .certs
TLS_CERT  ?= $(if $(TS_NAME),$(CERTS)/$(TS_NAME).crt,$(OPENAPPLY_TLS_CERT))
TLS_KEY   ?= $(if $(TS_NAME),$(CERTS)/$(TS_NAME).key,$(OPENAPPLY_TLS_KEY))

.DEFAULT_GOAL := install
.PHONY: install dev kill cert serve

install:
	npm install

# Free our ports first so the dashboard can always bind. OPENAPPLY_BIND defaults to 0.0.0.0 so a phone on the same
# Wi-Fi or Tailnet reaches it (the CLI prints the LAN address). https comes from Tailscale: we run `tailscale serve`
# (no cert of our own) unless the dashboard is given its own cert via TS_NAME/OPENAPPLY_TLS_CERT/OPENAPPLY_TLS_KEY.
dev: kill
	@if [ "$(TS_SERVE)" != "0" ] && [ -z "$(TLS_CERT)" ] && command -v tailscale >/dev/null 2>&1; then \
		tailscale serve --bg $(DASH_PORT) 2>&1 | sed 's/^/  /'; \
	fi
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

# Opt-in: a Let's Encrypt cert for this machine's tailnet name, for the dashboard to serve https itself
# (needs the tailscale CLI; see `tailscale status`). Usually unnecessary: `make dev` uses `tailscale serve`.
cert:
	@test -n "$(TS_NAME)" || { echo "Set TS_NAME=<machine>.tailnet.ts.net (see: tailscale status)"; exit 1; }
	mkdir -p $(CERTS)
	tailscale cert --cert-file=$(CERTS)/$(TS_NAME).crt --key-file=$(CERTS)/$(TS_NAME).key $(TS_NAME)

# What `make dev` sets up: Tailscale holds the cert and proxies https to the dashboard's port (re-runnable).
serve:
	tailscale serve --bg $(DASH_PORT)
	@echo "https://<this-machine>.tailnet.ts.net/ now proxies to 127.0.0.1:$(DASH_PORT)"
