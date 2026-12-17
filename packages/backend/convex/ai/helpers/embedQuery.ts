import { embed } from "ai";
import { rag } from "../../rag";

/**
 * The vector every lane of a recall searches by (#1078): a text query
 * embedded once with the namespace's own model (the one `rag` indexes with,
 * as `embedSessionText` explains), and the tokens that took; a vector as
 * given, for nothing. Throws when the embed fails: recall reports that as a
 * search that never ran.
 */
export async function embedQuery(
	query: string | number[]
): Promise<{ vector: number[]; tokens: number }> {
	if (typeof query !== "string") {
		return { tokens: 0, vector: query };
	}
	// A provider may leave usage out, whatever the SDK's type says.
	const {
		embedding,
		usage,
	}: { embedding: number[]; usage?: { tokens?: number } } = await embed({
		model: rag.options.textEmbeddingModel,
		value: query,
	});
	return { tokens: usage?.tokens ?? 0, vector: embedding };
}
