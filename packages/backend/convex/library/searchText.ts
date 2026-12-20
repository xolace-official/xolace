import type { Doc } from "../_generated/dataModel";
import { topicSlug } from "../ai/paths/catalog";

export const asWords = (s: string) =>
	s.toLowerCase().replace(/[-_]+/g, " ").trim();

const joinWords = (parts: (string | undefined)[]) =>
	parts
		.filter((s): s is string => !!s)
		.map(asWords)
		.join(" ");

export const searchTextOf = (
	e: Pick<Doc<"library_entries">, "title" | "dek" | "storyDescriptor">,
	facets: Iterable<{ slug: string }>
) =>
	joinWords([
		e.title,
		e.dek,
		e.storyDescriptor,
		...Array.from(facets, (f) => f.slug),
	]);

export const trackSearchTextOf = (
	t: Pick<
		Doc<"audio_tracks">,
		| "family"
		| "title"
		| "topic"
		| "tags"
		| "sourceTags"
		| "narrators"
		| "seriesTitle"
		| "secondaryTopic"
		| "sound"
		| "whatItsFor"
	>
) =>
	joinWords([
		t.title,
		topicSlug(t.topic),
		...t.tags,
		...(t.narrators ?? []),
		t.seriesTitle,
		...(t.family === "music"
			? [
					...t.sourceTags,
					t.secondaryTopic && topicSlug(t.secondaryTopic),
					t.whatItsFor,
					...(t.sound?.instruments ?? []),
					...(t.sound?.natureSounds ?? []),
				]
			: []),
	]);
