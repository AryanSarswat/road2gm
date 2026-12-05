.DEFAULT_GOAL := help
.PHONY: help install start dev restart test lint lint-fix verify-courses ci release clean

help: ## List the commands
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-15s %s\n", $$1, $$2}'

install: ## Install dependencies (Stockfish too, with Homebrew)
	@command -v stockfish >/dev/null || brew install stockfish
	npm install

start: ## Run the app at http://localhost:3000
	npm start

dev: ## Run the app and restart it when server code changes
	node --watch --env-file-if-exists=.env server.js

restart: ## Restart a running app (an open page's in-flight requests fail; refresh after)
	-kill $$(lsof -tiTCP:$${PORT:-3000} -sTCP:LISTEN) 2>/dev/null
	npm start

test: ## Run the tests (needs Stockfish)
	npm test

lint: ## Run ESLint
	npm run lint

lint-fix: ## Run ESLint and fix what it can
	npx eslint . --fix

verify-courses: ## Re-check every course exercise with Stockfish at depth 22 (slow)
	npm run verify-courses

ci: lint test ## What CI runs: lint, then tests

release: ci ## Tag a release, e.g. make release TAG=v1.0.0 (CI then creates the GitHub release)
	@test -n "$(TAG)" || (echo "Usage: make release TAG=v1.0.0" && exit 1)
	git tag -a $(TAG) -m "$(TAG)"
	git push origin $(TAG)

clean: ## Remove node_modules (never touches data/)
	rm -rf node_modules
