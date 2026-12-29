interface RecentMetadataEntry {
	granularLabel?: string;
	intensity: number;
	primaryEmotion: string;
	temporalContext?: string;
	thematicTags: string[];
	/** The classifier gave no reading, so there is no feeling here to report. */
	unread?: boolean;
	userLanguageTags: string[];
}

interface RecentSessionEntry {
	createdAt: number;
	entryType: string;
	mirrorText?: string;
	pathChosen?: string;
	state: string;
	timeOfDay?: string;
}

interface ProfileSummary {
	averageSessionDuration?: number;
	currentStreak: number;
	dominantEmotionTags: string[];
	onboardingComplete: boolean;
	sessionCount: number;
}

interface PatternSummaryInput {
	isFirstSession: boolean;
	mirrorTone: string;
	profile: ProfileSummary;
	recentMetadata: RecentMetadataEntry[];
	recentSessions: RecentSessionEntry[];
}

export function buildPatternSummary(input: PatternSummaryInput): string {
	const {
		profile,
		recentMetadata,
		recentSessions,
		isFirstSession,
		mirrorTone,
	} = input;

	if (isFirstSession) {
		return `First session. No history. Mirror tone: ${mirrorTone}.`;
	}

	const lines: string[] = [];

	lines.push(
		`Sessions: ${profile.sessionCount}. Streak: ${profile.currentStreak}.`
	);

	if (profile.dominantEmotionTags.length > 0) {
		lines.push(`Dominant emotions: ${profile.dominantEmotionTags.join(", ")}.`);
	}

	lines.push(...buildEmotionPatternLines(recentMetadata));

	if (recentSessions.length > 0) {
		const pathCounts = new Map<string, number>();
		for (const s of recentSessions) {
			if (s.pathChosen) {
				pathCounts.set(s.pathChosen, (pathCounts.get(s.pathChosen) ?? 0) + 1);
			}
		}
		if (pathCounts.size > 0) {
			const paths = [...pathCounts.entries()]
				.sort((a, b) => b[1] - a[1])
				.map(([path, count]) => `${path} (${count}x)`)
				.join(", ");
			lines.push(`Path preferences: ${paths}.`);
		}
	}

	lines.push(`Mirror tone: ${mirrorTone}.`);

	return lines.join(" ");
}

export function buildArticulatorPatternSummary(
	input: Pick<PatternSummaryInput, "recentMetadata" | "isFirstSession">
): string {
	if (input.isFirstSession) {
		return "First session. No history.";
	}
	const lines = buildEmotionPatternLines(input.recentMetadata);
	return lines.length > 0 ? lines.join(" ") : "No recent emotional data.";
}

function buildEmotionPatternLines(entries: RecentMetadataEntry[]): string[] {
	const recentMetadata = entries.filter((m) => !m.unread);
	if (recentMetadata.length === 0) {
		return [];
	}

	const lines: string[] = [];
	const emotionCounts = new Map<string, number>();
	let totalIntensity = 0;
	const allThemes = new Set<string>();

	for (const m of recentMetadata) {
		emotionCounts.set(
			m.primaryEmotion,
			(emotionCounts.get(m.primaryEmotion) ?? 0) + 1
		);
		totalIntensity += m.intensity;
		for (const t of m.thematicTags) {
			allThemes.add(t);
		}
	}

	const sorted = [...emotionCounts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([emotion, count]) => `${emotion} (${count}x)`)
		.join(", ");

	lines.push(`Recent emotions: ${sorted}.`);
	lines.push(
		`Avg intensity: ${(totalIntensity / recentMetadata.length).toFixed(1)}/10.`
	);

	if (allThemes.size > 0) {
		lines.push(`Themes: ${[...allThemes].slice(0, 5).join(", ")}.`);
	}

	if (recentMetadata.length >= 4) {
		const windowSize = Math.floor(recentMetadata.length / 2);
		const recent = recentMetadata.slice(0, windowSize).map((m) => m.intensity);
		const older = recentMetadata.slice(-windowSize).map((m) => m.intensity);
		const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
		const olderAvg = older.reduce((a, b) => a + b, 0) / older.length;
		const delta = recentAvg - olderAvg;

		if (delta > 1) {
			lines.push("Intensity trend: increasing.");
		} else if (delta < -1) {
			lines.push("Intensity trend: decreasing.");
		} else {
			lines.push("Intensity trend: stable.");
		}
	}

	return lines;
}

export function collectRecentMirrors(
	recentSessions: RecentSessionEntry[]
): string[] {
	return recentSessions
		.flatMap((s) => (s.mirrorText ? [s.mirrorText] : []))
		.slice(0, 3);
}
