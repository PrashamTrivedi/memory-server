import { bindings, defineConfig } from "cf/config";

/**
 * Secret-like files were detected but not read or migrated: .dev.vars, .env.sample. Only `secrets.required` entries are migrated.
 * @see https://developers.cloudflare.com/workers/configuration/secrets/
 */

export default defineConfig({
	worker: {
		name: "memory-server",
		compatibilityDate: "2026-12-17",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "src/index.ts",
		limits: {
			cpuMs: 50,
		},
		observability: {
			enabled: true,
		},
		env: {
			ENVIRONMENT: bindings.text("development"),
			AI_SEARCH: bindings.aiSearch({
				name: "memory-server-search",
			}),
			DB: bindings.d1({
				name: "memory-db",
				id: "8331bbd8-20cb-40b3-a12f-52851bc08227",
			}),
			FEEDBACK_DB: bindings.d1({
				name: "mcp-feedback",
				id: "c78bfa53-1bb4-4c84-8d7f-e8378be67138",
			}),
			CACHE_KV: bindings.kv({
				id: "32ccd77eecf84aa08f3ded49aeb8ca69",
			}),
			TEMP_MEMORIES_KV: bindings.kv({
				id: "04721ad34777453f9ae3fcd1e6a0c4c8",
			}),
			MCP_APPS_KV: bindings.kv({
				id: "63b107b290d142b0a0e46db959ba1e51",
			}),
			SKILL_TEMPLATES: bindings.r2({
				name: "memory-skill-templates",
			}),
			BROWSER: bindings.browser({}),
			API_RATE_LIMITER: bindings.rateLimit({
				namespace: "1001",
				simple: {
					limit: 1000,
					period: 60,
				},
			}),
			MCP_RATE_LIMITER: bindings.rateLimit({
				namespace: "1002",
				simple: {
					limit: 500,
					period: 60,
				},
			}),
		},
	},
});
