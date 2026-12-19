import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect } from "react";
import type { Subjects } from "@/features/lantern/subjects/subjects-data";
import { trackLibrary } from "@/lib/library-analytics";

export function useSubjects(letter?: string): Subjects {
	const subjects = useQuery(api.library.home.getSubjects, {});
	const posthog = usePostHog();
	// biome-ignore lint/correctness/useExhaustiveDependencies: tracked once per open, with the letter it opened at.
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the subjects opened, once per open.
	useEffect(() => {
		trackLibrary(posthog, "library_subjects_opened", {
			letter: letter ?? null,
		});
	}, []);
	return { state: { letter, subjects } };
}
