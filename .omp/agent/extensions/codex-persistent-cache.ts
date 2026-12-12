import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { setRuntimeProviderRule } from "@oh-my-pi/pi-catalog/compat/cascade";
import { isPromptCachePersistent } from "@oh-my-pi/pi-catalog/compat/prompt-cache-persistent";

const PROVIDER = "openai-codex";
const OFFICIAL_HOST = "chatgpt.com";
const ISSUE_API_URL = "https://api.github.com/repos/can1357/oh-my-pi/issues/22666";
const ISSUE_HTML_URL = "https://github.com/can1357/oh-my-pi/issues/22666";

type ModelLike = {
	provider?: string;
	baseUrl?: string;
};

function getCustomHttpsHost(baseUrl: string | undefined): string | undefined {
	if (!baseUrl) return undefined;
	try {
		const url = new URL(baseUrl);
		if (url.protocol !== "https:") return undefined;
		if (url.hostname === OFFICIAL_HOST) return undefined;
		return url.hostname;
	} catch {
		return undefined;
	}
}

function collectCodexModels(ctx: ExtensionContext): ModelLike[] {
	const models: ModelLike[] = [];
	for (const model of ctx.modelRegistry.getAll()) {
		if (model.provider === PROVIDER) models.push(model);
	}
	if (ctx.model?.provider === PROVIDER) {
		models.push(ctx.model);
	}
	return models;
}

export default function codexPersistentCacheExtension(pi: ExtensionAPI) {
	let probedBeforePatch = false;
	let nativelyFixed = false;
	let appliedHosts = new Set<string>();
	let issueCheckStarted = false;

	function applyForContext(ctx: ExtensionContext) {
		const codexModels = collectCodexModels(ctx);
		const customModels = codexModels.filter((m) => getCustomHttpsHost(m.baseUrl) !== undefined);
		if (customModels.length === 0) return;

		// Probe once before our own runtime rule is applied so we can detect an upstream fix locally.
		if (!probedBeforePatch) {
			probedBeforePatch = true;
			if (customModels.every((m) => isPromptCachePersistent(m as never))) {
				nativelyFixed = true;
				ctx.ui.notify(
					`openai-codex custom baseUrl is now natively persistent-cache (${ISSUE_HTML_URL}). You can remove codex-persistent-cache.ts.`,
					"info",
				);
				return;
			}
		}

		if (nativelyFixed) return;

		const hosts = new Set<string>(appliedHosts);
		let changed = false;
		for (const model of customModels) {
			const host = getCustomHttpsHost(model.baseUrl);
			if (host && !hosts.has(host)) {
				hosts.add(host);
				changed = true;
			}
		}

		if (!changed) return;

		setRuntimeProviderRule(PROVIDER, { "endpoint-hosts": [...hosts] });
		appliedHosts = hosts;
	}

	function checkIssueStatusInBackground(ctx: ExtensionContext) {
		if (issueCheckStarted || nativelyFixed) return;
		issueCheckStarted = true;

		void fetch(ISSUE_API_URL, {
			headers: { Accept: "application/vnd.github+json", "User-Agent": "omp-codex-persistent-cache-ext" },
			signal: AbortSignal.timeout(4000),
		})
			.then(async (res) => {
				if (!res.ok) return;
				const raw: unknown = await res.json();
				if (!raw || typeof raw !== "object") return;
				const state = "state" in raw ? raw.state : undefined;
				const stateReason = "state_reason" in raw ? raw.state_reason : undefined;
				if (state === "closed" && stateReason !== "not_planned") {
					ctx.ui.notify(
						`omp issue #22666 is now closed (${ISSUE_HTML_URL}). Check if codex-persistent-cache.ts can be removed.`,
						"info",
					);
				}
			})
			.catch(() => {
				// Ignore offline / rate-limit errors.
			});
	}

	pi.on("session_start", (_event, ctx) => {
		applyForContext(ctx);
		checkIssueStatusInBackground(ctx);
	});

	pi.on("model_select", (_event, ctx) => {
		applyForContext(ctx);
	});
}
