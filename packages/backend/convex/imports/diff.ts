import { ValidationError } from "convex-helpers/validators";

export interface FieldChange {
	after?: string;
	before?: string;
	field: string;
	long?: boolean;
}

export interface ViewField {
	exact?: string;
	long?: boolean;
	value: string | undefined;
}

export type View = Record<string, ViewField>;

const DAY_MS = 86_400_000;

export const showDate = (ms: number | undefined) =>
	ms === undefined ? undefined : new Date(ms).toISOString().slice(0, 10);

export const showTime = (ms: number | undefined) =>
	ms === undefined
		? undefined
		: `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

export const showInstant = (ms: number | undefined) =>
	ms === undefined ? undefined : new Date(ms).toISOString();

export const dateField = (ms: number | undefined): ViewField => ({
	exact: showInstant(ms),
	value: showDate(ms),
});

export const timeField = (ms: number | undefined): ViewField => ({
	exact: showInstant(ms),
	value: showTime(ms),
});

export const showBool = (value: boolean | undefined) => {
	if (value === undefined) {
		return;
	}
	return value ? "Yes" : "No";
};

export const showList = (values: readonly string[] | undefined) =>
	values && values.length > 0 ? values.join(", ") : undefined;

export const listField = (
	values: readonly string[] | undefined
): ViewField => ({
	exact: values && values.length > 0 ? JSON.stringify(values) : undefined,
	value: showList(values),
});

const SECONDS_PER_MIN = 60;

export function showDuration(sec: number | undefined) {
	if (sec === undefined) {
		return;
	}
	const minutes = Math.floor(sec / SECONDS_PER_MIN);
	const seconds = String(Math.round(sec % SECONDS_PER_MIN)).padStart(2, "0");
	return `${minutes}:${seconds}`;
}

export const showDays = (days: number | undefined) =>
	days === undefined ? undefined : `${days} day${days === 1 ? "" : "s"}`;

export const showText = (value: string | undefined) =>
	value?.trim() ? value : undefined;

const SHORT_HASH = 8;

export const showHash = (sha256: string | undefined) =>
	sha256 ? `file ${sha256.slice(0, SHORT_HASH)}…` : undefined;

export const hashField = (sha256: string | undefined): ViewField => ({
	exact: sha256 || undefined,
	value: showHash(sha256),
});

const whole = (f: ViewField | undefined) => f?.exact ?? f?.value;

export function diffViews(before: View, after: View): FieldChange[] {
	const changes: FieldChange[] = [];
	for (const field of new Set([
		...Object.keys(after),
		...Object.keys(before),
	])) {
		const was = before[field];
		const now = after[field];
		if (whole(was) === whole(now)) {
			continue;
		}
		const precise = was?.value === now?.value;
		changes.push({
			after: precise ? whole(now) : now?.value,
			before: precise ? whole(was) : was?.value,
			field,
			...((before[field]?.long || after[field]?.long) && { long: true }),
		});
	}
	return changes;
}

export const daysSince = (ms: number, now: number) =>
	Math.floor((now - ms) / DAY_MS);

export function describeInvalid(error: unknown) {
	if (!(error instanceof ValidationError)) {
		return "doesn't match the record shape";
	}
	const field = error.path ? `"${error.path}"` : "the record";
	if (error.expected === "nothing") {
		return `${field} isn't a field this record has`;
	}
	return `${field} should be ${error.expected}, not ${error.got}`;
}
