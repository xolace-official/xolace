import { openai } from "@ai-sdk/openai";
import { RAG } from "@convex-dev/rag";
import { components } from "./_generated/api";
import { EMBEDDING_MODEL } from "./memory/costPrices";

export const REFLECTION_POOL_NAMESPACE = "reflection-pool";

// every declared filter name must be supplied on EVERY rag.add() call,
// regardless of namespace — the package validates presence, not a subset.
// Fields that don't apply to a given namespace use the sentinels below.
export const NO_GRANULAR_LABEL = "";
export const EPISODIC_STATUS = "n/a";
export const REPLY_STATUS = "reply";
export const ITEM_STATUS = "item";
export const TOOL_LABEL = "tool";
/**
 * A kit tool's entry (#1250): its own label and status, so own-item recall
 * (`status: item`) never sees it and tool search reaches it only while kits
 * are on (`granularLabel: kit_tool`).
 */
export const KIT_TOOL_LABEL = "kit_tool";
export const KIT_TOOL_STATUS = "kit_tool";
export const NO_PRIMARY_EMOTION = "n/a";
export const NO_STATUS = "n/a";

export const rag = new RAG(components.rag, {
	embeddingDimension: 1536,
	filterNames: ["primaryEmotion", "granularLabel", "status"],
	textEmbeddingModel: openai.embedding(EMBEDDING_MODEL),
});
