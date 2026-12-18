# OpenApply — developer helpers.
#
#   make            install dependencies (the default goal; same as `make install`)
#   make dev        free this project's own ports, then run the dashboard on the network (0.0.0.0)
#   make kill       stop whatever this project left listening on its own ports
#
# "Our own" ports are the dashboard (OPENAPPLY_PORT, default 4646) and the CDP
# debugging port OpenApply's Playwright browser listens on (OPENAPPLY_CDP_PORT,
# default 9333). Set either variable in the environment to override.

DASH_PORT ?= $(or $(OPENAPPLY_PORT),4646)
CDP_PORT  ?= $(or $(OPENAPPLY_CDP_PORT),9333)
PORTS     := $(DASH_PORT) $(CDP_PORT)

.DEFAULT_GOAL := install
.PHONY: install dev kill

install:
	npm install

# Free our ports first so the dashboard can always bind. OPENAPPLY_BIND=0.0.0.0 listens on every
# interface, so a phone on the same Wi-Fi or Tailnet reaches it (the CLI prints the LAN address).
dev: kill
	OPENAPPLY_BIND=0.0.0.0 npm run cli -- ui $(DASH_PORT)

# Kill only listeners on our own ports; nothing else is touched.
kill:
	@for port in $(PORTS); do \
		pids=$$(lsof -tiTCP:$$port -sTCP:LISTEN 2>/dev/null || true); \
		if [ -n "$$pids" ]; then \
			echo "freeing port $$port (pid $$pids)"; \
			kill $$pids 2>/dev/null || true; \
		fi; \
	done
