import { embed } from "ai";
import { rag } from "../../rag";

export async function embedSessionText(text: string): Promise<number[] | null> {
	try {
		const { embedding } = await embed({
			model: rag.options.textEmbeddingModel,
			value: text,
		});
		return embedding;
	} catch (error) {
		console.error("embedSessionText failed", error);
		return null;
	}
}
