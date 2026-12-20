import { v } from "convex/values";

/**
 * What a xolacer is here for — a fixed, self-declared taxonomy.
 *
 * `label` is the compact chip (roster rows, profile); `pickerLabel` is the
 * fuller phrasing used in the setup list; `listensTo` completes
 * "<name> listens to ___." on the session-end suggestion card.
 */
export const SPECIALTIES = [
	{
		label: "Anxiety",
		listensTo: "anxiety and overthinking",
		pickerLabel: "Anxiety & overthinking",
		slug: "anxiety",
	},
	{
		label: "Sleep",
		listensTo: "sleepless nights and exhaustion",
		pickerLabel: "Sleep & exhaustion",
		slug: "sleep",
	},
	{
		label: "Loneliness",
		listensTo: "loneliness",
		pickerLabel: "Loneliness",
		slug: "loneliness",
	},
	{
		label: "Grief",
		listensTo: "grief and loss",
		pickerLabel: "Grief & loss",
		slug: "grief",
	},
	{
		label: "Burnout",
		listensTo: "burnout and work stress",
		pickerLabel: "Burnout & work stress",
		slug: "burnout",
	},
	{
		label: "Relationships",
		listensTo: "relationships",
		pickerLabel: "Relationships",
		slug: "relationships",
	},
	{
		label: "Family",
		listensTo: "family",
		pickerLabel: "Family",
		slug: "family",
	},
	{
		label: "Identity",
		listensTo: "identity and belonging",
		pickerLabel: "Identity & belonging",
		slug: "identity",
	},
	{
		label: "Addiction",
		listensTo: "addiction and staying sober",
		pickerLabel: "Addiction & recovery",
		slug: "addiction",
	},
	{
		label: "Studies",
		listensTo: "studies and exams",
		pickerLabel: "Studies & exams",
		slug: "studies",
	},
	{
		label: "Big changes",
		listensTo: "big life changes",
		pickerLabel: "Big life changes",
		slug: "change",
	},
] as const;

export type Specialty = (typeof SPECIALTIES)[number]["slug"];

export const MAX_SPECIALTIES = 4;

export const specialtyValidator = v.union(
	...SPECIALTIES.map((specialty) => v.literal(specialty.slug))
);

export function isSpecialty(slug: string | undefined): slug is Specialty {
	return SPECIALTIES.some((specialty) => specialty.slug === slug);
}

export function specialtyLabel(slug: string): string {
	return (
		SPECIALTIES.find((specialty) => specialty.slug === slug)?.label ?? slug
	);
}

/** Completes "<name> listens to ___." Falls back to the slug's own words. */
export function specialtyListensTo(slug: string): string {
	return (
		SPECIALTIES.find((specialty) => specialty.slug === slug)?.listensTo ?? slug
	);
}
