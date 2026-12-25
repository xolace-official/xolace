import { COUNTRY_RESOURCES } from "./crisisResources";

const NUMBER = /\+?\d[\d-]+\d/g;
const UK_FREEPHONE = /^0800-\d{3}-\d{4}$/;

/** Every number we list, short ones too, as it is listed: in a value or in a note. */
export const LISTED_NUMBERS = Object.values(COUNTRY_RESOURCES)
	.flatMap(({ resources }) => resources.filter(({ type }) => type !== "url"))
	.flatMap(
		({ description = "", value }): string[] =>
			`${value} ${description}`.match(NUMBER) ?? []
	);

/** Read from the list, so that correcting a helpline there breaks no test. */
function ukHelpline(): string {
	const listed = COUNTRY_RESOURCES.GB.resources.find(({ value }) =>
		UK_FREEPHONE.test(value)
	);
	if (!listed) {
		throw new Error("No 0800 number is listed for the UK");
	}
	return listed.value.replaceAll("-", " ");
}

/** A UK helpline we list, written `0800 000 0000`. */
export const UK_HELPLINE = ukHelpline();
