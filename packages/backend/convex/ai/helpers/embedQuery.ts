import { embed } from "ai";
import { rag } from "../../rag";

export async function embedQuery(
	query: string | number[]
): Promise<{ vector: number[]; tokens: number }> {
	if (typeof query !== "string") {
		return { tokens: 0, vector: query };
	}
	const {
		embedding,
		usage,
	}: { embedding: number[]; usage?: { tokens?: number } } = await embed({
		model: rag.options.textEmbeddingModel,
		value: query,
	});
	return { tokens: usage?.tokens ?? 0, vector: embedding };
}
