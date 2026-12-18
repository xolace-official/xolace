// Per-country crisis resources (emergency number and helplines). Client-safe: the
// mobile crisis resources screen and the backend both read this list, so the app
// and a channel's crisis reply never give a user two different numbers. The
// safeguard's cards (`ai/safeguard.ts`, `resourcesFor`) are built from it too.

// biome-ignore lint/style/useConsistentTypeDefinitions: stored as a Convex Value, which needs an index signature an interface lacks.
export type Resource = {
	type: "phone" | "url" | "text" | "email";
	source:
		| "crisis_line"
		| "xolace_support"
		| "text_support"
		| "local_service"
		| "online_resource";
	priority: number;
	label: string;
	value: string;
	description?: string;
};

export type CountryCode =
	| "GH"
	| "US"
	| "GB"
	| "AU"
	| "CA"
	| "NG"
	| "DE"
	| "KE"
	| "FR"
	| "ZA";

export interface CountryData {
	emergencyNumber: string;
	flag: string;
	name: string;
	resources: Resource[];
}

export const LAST_UPDATED = "2026-12-16";

// Resources are in display order; keep sorted by priority when adding entries.
export const COUNTRY_RESOURCES: Record<CountryCode, CountryData> = {
	AU: {
		emergencyNumber: "000",
		flag: "🇦🇺",
		name: "Australia",
		resources: [
			{
				label: "Lifeline Australia",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "13-11-14",
			},
			{
				label: "Lifeline Australia (SMS)",
				priority: 1,
				source: "text_support",
				type: "text",
				value: "Text 0477-13-11-14",
			},
			{
				label: "Beyond Blue",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "1300-224-636",
			},
			{
				label: "Suicide Callback Service",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "1300-659-467",
			},
			{
				label: "1800RESPECT (Domestic Violence)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1800-737-732",
			},
			{
				label: "Kids Helpline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1800-551-800",
			},
			{
				label: "LGBTQ+ Crisis Hotline (QLife)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1800-184-527",
			},
			{
				label: "MensLine Australia",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "1300-789-978",
			},
			{
				description: "Culturally safe crisis support",
				label: "13YARN (Indigenous Support)",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "13-92-76",
			},
			{
				label: "National Alcohol & Other Drugs Hotline",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "1800-250-015",
			},
		],
	},
	CA: {
		emergencyNumber: "911",
		flag: "🇨🇦",
		name: "Canada",
		resources: [
			{
				label: "Suicide Crisis Helpline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "988",
			},
			{
				description: "24/7",
				label: "Talk Suicide Canada",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "1-833-456-4566",
			},
			{
				description: "24/7",
				label: "Talk Suicide Canada (SMS)",
				priority: 1,
				source: "text_support",
				type: "text",
				value: "Text 45645",
			},
			{
				label: "Crisis Services Canada",
				priority: 1,
				source: "online_resource",
				type: "url",
				value: "https://www.crisisservicescanada.ca/en/",
			},
			{
				description: "BC/Yukon. Toll Free TTY: 1-800-563-0808",
				label: "Domestic Violence Helpline (Victim Link)",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "604-875-0885",
			},
			{
				label: "Domestic Violence BC",
				priority: 2,
				source: "online_resource",
				type: "url",
				value: "https://www.domesticviolencebc.ca",
			},
			{
				description: "Available 24/7 for youth",
				label: "Kids Help Phone",
				priority: 3,
				source: "text_support",
				type: "text",
				value: "Text 686868",
			},
			{
				label: "Trans Lifeline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1-877-330-6366",
			},
			{
				label: "National Overdose Response Service",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "1-888-688-6677",
			},
			{
				label: "National Eating Disorders (NEDA)",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "866-662-1235",
			},
			{
				label: "Canada Association for Suicide Prevention",
				priority: 5,
				source: "online_resource",
				type: "url",
				value: "https://suicideprevention.ca/resources/",
			},
		],
	},
	DE: {
		emergencyNumber: "112",
		flag: "🇩🇪",
		name: "Germany",
		resources: [
			{
				description: "Also: 0800-111-0222. Free, 24/7",
				label: "Suicide Prevention Helpline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-111-0111",
			},
			{
				label: "Violence Against Women Helpline",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "116-016",
			},
			{
				label: "Children, Young People & Parents",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "116-111",
			},
			{
				label: "Child & Adolescent Emergency (Assault/DV)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "+49-40-428490",
			},
			{
				label: "Young People in Crisis (krisenchat)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "+49-157-35998143",
			},
			{
				label: "Substance Abuse Helpline",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "0180-365-2407",
			},
		],
	},
	FR: {
		emergencyNumber: "112",
		flag: "🇫🇷",
		name: "France",
		resources: [
			{
				description: "Free, 24/7",
				label: "Suicide Prevention Hotline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "3114",
			},
			{
				label: "Violence Against Women",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "3919",
			},
			{
				label: "Suicide Ecoute",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "01-45-39-40-00",
			},
			{
				description: "3pm–11pm daily",
				label: "SOS Help (English speakers)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "01-46-21-46-46",
			},
			{
				description: "Free, for youth",
				label: "Fil Santé Jeunes (Youth)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "0800-235-236",
			},
			{
				label: "SAMU (Medical Emergency)",
				priority: 3,
				source: "local_service",
				type: "phone",
				value: "15",
			},
			{
				label: "SOS Amitié",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "+33-1-40-09-15-22",
			},
			{
				label: "Emergency (Deaf/Hard-of-Hearing)",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "114",
			},
		],
	},
	GB: {
		emergencyNumber: "999",
		flag: "🇬🇧",
		name: "United Kingdom",
		resources: [
			{
				label: "Suicide Helpline UK",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-689-5652",
			},
			{
				label: "CALM (Campaign Against Living Miserably)",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-58-58-58",
			},
			{
				label: "Crisis Text Line",
				priority: 1,
				source: "text_support",
				type: "text",
				value: "Text SHOUT to 85258",
			},
			{
				label: "Self-Harm Hotline (Samaritans)",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "116-123",
			},
			{
				label: "NHS (Non-Emergency Help)",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "111",
			},
			{
				label: "National Domestic Abuse Helpline (24/7)",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "0808-2000-247",
			},
			{
				label: "Eating Disorder Adult Helpline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "0808-801-0677",
			},
			{
				description: "Families affected by drugs or alcohol",
				label: "ADFAM",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "020-3817-9410",
			},
			{
				label: "National Advice Service",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "0300-5000-927",
			},
		],
	},
	GH: {
		emergencyNumber: "112",
		flag: "🇬🇭",
		name: "Ghana",
		resources: [
			{
				description: "Free, 24/7",
				label: "Mental Health Authority",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-678-678",
			},
			{
				description: "24-hour counselling for people in distress",
				label: "Lifeline Ghana",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "233-244-846-701",
			},
			{
				label: "National Lifeline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "233-2-444-71279",
			},
			{
				label: "Police",
				priority: 2,
				source: "local_service",
				type: "phone",
				value: "191",
			},
			{
				label: "Ambulance",
				priority: 2,
				source: "local_service",
				type: "phone",
				value: "193",
			},
			{
				description: "Toll Free. Also: 055-100-0900",
				label: "DOVVSU (Domestic Violence)",
				priority: 3,
				source: "local_service",
				type: "phone",
				value: "18555",
			},
			{
				label: "Stop Abuse Ghana",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "0243-381-040",
			},
			{
				label: "The Ark Foundation",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "0243-777-773",
			},
			{
				description: "Gender Studies & Human Rights. Also: 0302-760-687",
				label: "GSHRDC",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "0302-760-688",
			},
			{
				description: "Also: 0302-688-187, 0302-688-184",
				label: "Ministry of Gender, Children & Social Protection",
				priority: 5,
				source: "local_service",
				type: "phone",
				value: "0302-688-181",
			},
		],
	},
	KE: {
		emergencyNumber: "999",
		flag: "🇰🇪",
		name: "Kenya",
		resources: [
			{
				description: "Toll free",
				label: "Suicide Prevention & Crisis Helpline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-723-253",
			},
			{
				label: "Gender-Based Violence Hotline",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "1195",
			},
			{
				description: "Gender Violence Recovery Centre. Also: 719-638-006",
				label: "GVRC 24hr Emergency Line",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "254-709-667-000",
			},
			{
				description: "Call or chat",
				label: "one2one Helpline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1190",
			},
			{
				description:
					"National Agency for Campaign Against Drug Abuse. Toll free.",
				label: "NACADA (Substance Abuse)",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "1192",
			},
		],
	},
	NG: {
		emergencyNumber: "112",
		flag: "🇳🇬",
		name: "Nigeria",
		resources: [
			{
				label: "Nigeria Suicide Prevention Hotline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "002341-912-5106",
			},
			{
				label: "Mentally Aware Nigeria Initiative (MANI)",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "809-111-6264",
			},
			{
				label: "Domestic & Sexual Violence Response Team",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "0800-033-3333",
			},
			{
				label: "Emergency Response Africa",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "808-530-9007",
			},
			{
				description: "Also: 0809-092-7555",
				label: "Child Helpline (HDI)",
				priority: 3,
				source: "local_service",
				type: "phone",
				value: "0808-055-1376",
			},
			{
				description: "Also: 080-7709-1124",
				label: "National Human Rights Commission (NHRC)",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "080-7709-1123",
			},
		],
	},
	US: {
		emergencyNumber: "911",
		flag: "🇺🇸",
		name: "United States",
		resources: [
			{
				label: "Suicide & Crisis Lifeline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "988",
			},
			{
				label: "Crisis Text Line",
				priority: 1,
				source: "text_support",
				type: "text",
				value: "Text HOME to 741741",
			},
			{
				label: "National Domestic Violence Hotline",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "1-800-799-7233",
			},
			{
				label: "Self-Harm Hotline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1-800-366-8288",
			},
			{
				label: "LGBT National Hotline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1-888-843-4564",
			},
			{
				label: "Trans Lifeline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "877-565-8860",
			},
			{
				label: "TREVOR Crisis Hotline",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "1-866-221-7044",
			},
			{
				label: "National Eating Disorders (NEDA)",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "866-662-1235",
			},
			{
				label: "National Crisis Line: Anorexia & Bulimia",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "1-800-233-4357",
			},
			{
				label: "National Alcohol & Drug Dependency Hope Line",
				priority: 4,
				source: "crisis_line",
				type: "phone",
				value: "1-800-622-2255",
			},
			{
				label: "Essential Local & Community Services",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "211",
			},
			{
				label: "Veterans Crisis Line",
				priority: 5,
				source: "online_resource",
				type: "url",
				value: "https://www.veteranscrisisline.net",
			},
			{
				label: "Lifeline Crisis Chat (Live Messaging)",
				priority: 5,
				source: "online_resource",
				type: "url",
				value: "https://chat.988lifeline.org",
			},
		],
	},
	ZA: {
		emergencyNumber: "10111",
		flag: "🇿🇦",
		name: "South Africa",
		resources: [
			{
				description: "Free, 24/7",
				label: "Suicide Crisis Helpline (SADAG)",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-567-567",
			},
			{
				description: "Also SMS 31393 for callback",
				label: "24hr Helpline",
				priority: 1,
				source: "crisis_line",
				type: "phone",
				value: "0800-12-13-14",
			},
			{
				label: "Depression & Anxiety Helpline",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "0800-70-80-90",
			},
			{
				label: "Life Line National Counselling",
				priority: 2,
				source: "crisis_line",
				type: "phone",
				value: "0861-322-322",
			},
			{
				label: "Mental Health Line",
				priority: 3,
				source: "crisis_line",
				type: "phone",
				value: "011-234-4837",
			},
			{
				description: "Department of Social Development. SMS 32312.",
				label: "Substance Abuse Helpline (DSD)",
				priority: 3,
				source: "local_service",
				type: "phone",
				value: "0800-12-13-14",
			},
			{
				label: "SA Federation for Mental Health",
				priority: 4,
				source: "local_service",
				type: "phone",
				value: "011-781-1852",
			},
		],
	},
};

/** IASP's directory of crisis centres: where to go when the country is unknown. */
export const IASP_DIRECTORY_URL =
	"https://www.iasp.info/resources/Crisis_Centres/";

/** True when `code` is a country this list has resources for. */
export function isCountryCode(
	code: string | null | undefined
): code is CountryCode {
	return (
		code !== null &&
		code !== undefined &&
		Object.hasOwn(COUNTRY_RESOURCES, code)
	);
}

/** Helplines at this priority are the ones to name first in a crisis. */
const FIRST_LINE_PRIORITY = 1;

export interface CrisisContacts {
	emergencyNumber: string;
	/** The country's priority-1 helplines, in display order. */
	helplines: Resource[];
}

/**
 * The emergency number and priority-1 helplines for an ISO country code, or null
 * when the list has nothing for it (callers fall back to IASP's directory).
 */
export function crisisContactsFor(
	countryCode: string | null | undefined
): CrisisContacts | null {
	if (!isCountryCode(countryCode)) {
		return null;
	}
	const country = COUNTRY_RESOURCES[countryCode];
	return {
		emergencyNumber: country.emergencyNumber,
		helplines: country.resources.filter(
			(r) => r.priority === FIRST_LINE_PRIORITY
		),
	};
}
