import type { Domain } from "../lib/understandingVocab";

export interface FactSession {
	alsoAbout: string[];
	at: number;
	checkIn: string | null;
	domains: Domain[];
	good: boolean;
	id: string;
	intensity: number;
	moodAfter: string | null;
	text: string | null;
	theirWords: string[];
}

interface Opts {
	now: number;
	search: (text: string) => Promise<string[]>;
	when: (at: number) => string;
}

const DAY = 86_400_000;
const QUIET_DAYS = 21;
const DROPPED_MIN = 3;
const TAKEOVER_GROWTH = 0.25;
const ABSENCE_MIN = 4;
const ABSENCE_SPAN_DAYS = 28;
const LIGHT_INTENSITY = 4;
const HEAVY_INTENSITY = 6;
const HEAVY_SEEDS = 5;
const RELIEF_SEEDS = 3;
const CANDIDATES = 5;

const endedLighter = (s: FactSession) =>
	s.moodAfter === "lighter" ||
	s.checkIn === "lighter" ||
	s.checkIn === "processed";
const fine = (mood: FactSession["moodAfter"]) =>
	mood === "lighter" || mood === "same";
const words = (s: FactSession) =>
	new Set(
		s.theirWords.flatMap((w) => w.toLowerCase().match(/[a-z']{4,}/g) ?? [])
	);
const touched = (s: FactSession, domain: Domain) => s.domains.includes(domain);

export async function rawMaterial(
	sessions: FactSession[],
	{ now, when, search }: Opts
) {
	const byId = new Map(sessions.map((s) => [s.id, s]));
	const oldest = [...sessions].sort((a, b) => a.at - b.at);
	const domains = [...new Set(oldest.flatMap((s) => s.domains))];

	const asked = new Map<string, Promise<string[]>>();
	const neighbours = async (s: FactSession) => {
		if (!s.text) {
			return [];
		}
		let pending = asked.get(s.id);
		if (!pending) {
			pending = search(s.text).catch(() => []);
			asked.set(s.id, pending);
		}
		return (await pending).flatMap((id) => {
			const hit = id === s.id ? undefined : byId.get(id);
			return hit ? [hit] : [];
		});
	};

	const heavy = [...sessions]
		.filter((s) => s.text && s.intensity >= HEAVY_INTENSITY)
		.sort((a, b) => b.intensity - a.intensity || b.at - a.at)
		.slice(0, HEAVY_SEEDS);
	const seen = new Set<string>();
	const threadCandidates: {
		domains: Domain[];
		sessions: string[];
		sharedWords: string[];
	}[] = [];
	for (const seed of heavy) {
		const other = (await neighbours(seed)).filter((n) =>
			n.domains.some((d) => !seed.domains.includes(d))
		);
		const ids = [seed, ...other].map((s) => s.id);
		const key = [...ids].sort().join();
		if (other.length === 0 || seen.has(key)) {
			continue;
		}
		seen.add(key);
		const theirs = words(seed);
		const shared = new Set(
			other.flatMap((n) => [...words(n)].filter((w) => theirs.has(w)))
		);
		threadCandidates.push({
			domains: [...new Set([seed, ...other].flatMap((s) => s.domains))],
			sessions: ids,
			sharedWords: [...shared],
		});
	}

	const checkInScore = (checkIn: string | null) => {
		if (checkIn === "processed") {
			return 3;
		}
		return checkIn === "lighter" ? 2 : 0;
	};
	const reliefScore = (s: FactSession) =>
		checkInScore(s.checkIn) +
		(s.moodAfter === "lighter" ? 1 : 0) +
		(s.good ? 1 : 0);
	const reliefSources: {
		about: Domain[];
		alike: { domains: Domain[]; endedLighter: boolean; sessionId: string }[];
		alsoAbout: string[];
		sessionId: string;
	}[] = [];
	for (const s of sessions
		.filter(endedLighter)
		.sort(
			(a, b) => reliefScore(b) - reliefScore(a) || a.intensity - b.intensity
		)
		.slice(0, RELIEF_SEEDS)) {
		reliefSources.push({
			about: s.domains,
			alike: (await neighbours(s)).map((n) => ({
				domains: n.domains,
				endedLighter: endedLighter(n),
				sessionId: n.id,
			})),
			alsoAbout: s.alsoAbout,
			sessionId: s.id,
		});
	}

	return {
		absences: absences(oldest, domains, when),
		crowdingOut: crowdingOut(oldest, now, when),
		reliefSources,
		sayVsAfter: sayVsAfter(oldest, domains),
		threadCandidates: threadCandidates.slice(0, CANDIDATES),
	};
}

function sayVsAfter(oldest: FactSession[], domains: Domain[]) {
	return domains.flatMap((domain) => {
		const pairs = oldest.filter(
			(s) => touched(s, domain) && s.moodAfter && s.checkIn
		);
		if (pairs.length < 2) {
			return [];
		}
		return [
			{
				domain,
				endedThenCheckIn: pairs.map((s) => ({
					checkIn: s.checkIn,
					ended: s.moodAfter,
					sessionId: s.id,
				})),
				heavierAfterEndingFine: pairs.filter(
					(s) => fine(s.moodAfter) && s.checkIn === "heavier"
				).length,
			},
		];
	});
}

function crowdingOut(oldest: FactSession[], now: number, when: Opts["when"]) {
	const parts = [
		...new Set(oldest.flatMap((s) => [...s.domains, ...s.alsoAbout])),
	];
	const has = (s: FactSession, part: string) =>
		(s.domains as string[]).includes(part) || s.alsoAbout.includes(part);
	const share = (list: FactSession[], d: Domain) =>
		list.filter((s) => touched(s, d)).length / list.length;
	return parts.flatMap((part) => {
		const mine = oldest.filter((s) => has(s, part));
		const lastAt = (mine.at(-1) ?? mine[0]).at;
		const before = oldest.filter((s) => s.at <= lastAt);
		const since = oldest.filter((s) => s.at > lastAt);
		if (
			mine.length < DROPPED_MIN ||
			now - lastAt < QUIET_DAYS * DAY ||
			since.length < 3
		) {
			return [];
		}
		const growth = (d: Domain) => share(since, d) - share(before, d);
		const took = [...new Set(since.flatMap((s) => s.domains))]
			.filter(
				(d) =>
					d !== part &&
					since.filter((s) => touched(s, d)).length >= 2 &&
					growth(d) >= TAKEOVER_GROWTH
			)
			.sort((a, b) => growth(b) - growth(a));
		return took.length
			? [
					{
						lastSeen: when(lastAt),
						sessionsBefore: mine.length,
						sinceThenMostlyAbout: took,
						wentQuiet: part,
					},
				]
			: [];
	});
}

function absences(
	oldest: FactSession[],
	domains: Domain[],
	when: Opts["when"]
) {
	return domains.flatMap((domain) => {
		const mine = oldest.filter((s) => touched(s, domain));
		if (
			mine.length < ABSENCE_MIN ||
			(mine.at(-1) ?? mine[0]).at - mine[0].at < ABSENCE_SPAN_DAYS * DAY
		) {
			return [];
		}
		const fact = {
			domain,
			neverAGoodOne: !mine.some((s) => s.good),
			neverALightOne: !mine.some(
				(s) => s.good || s.intensity <= LIGHT_INTENSITY
			),
			neverEndedLighter: !mine.some(endedLighter),
			sessions: mine.length,
			since: when(mine[0].at),
		};
		return fact.neverEndedLighter || fact.neverALightOne || fact.neverAGoodOne
			? [fact]
			: [];
	});
}
