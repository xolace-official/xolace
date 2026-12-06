/**
 * A gift's code (#1024): what the claimer types, or the gift link carries.
 * Eight characters from an alphabet without look-alikes (no 0/O, 1/I/L),
 * grouped by four for reading out: "K7QX-29PM". 31^8 is about 8.5 × 10^11
 * codes, out of reach of guessing once claiming is rate-limited (#1025). Made
 * in an action, where `crypto.getRandomValues` is the platform's own, not a
 * mutation's seeded generator.
 */

/** 8 digits and 23 letters: none mistaken for another when read or typed. */
export const GIFT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const LENGTH = 8;
const GROUP = 4;
/** The largest multiple of the alphabet under 256: bytes past it are dropped, so no character is likelier. */
const UNBIASED_BELOW =
	Math.floor(256 / GIFT_CODE_ALPHABET.length) * GIFT_CODE_ALPHABET.length;

/** A fresh, random gift code: "K7QX-29PM". */
export function newGiftCode(): string {
	let code = "";
	while (code.length < LENGTH) {
		for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH))) {
			if (byte < UNBIASED_BELOW && code.length < LENGTH) {
				code += GIFT_CODE_ALPHABET[byte % GIFT_CODE_ALPHABET.length];
			}
		}
	}
	return `${code.slice(0, GROUP)}-${code.slice(GROUP)}`;
}

/** Where a gift's code is opened: the marketing site's gift page, or the app through its universal link (#1027). */
export const giftLink = (code: string) =>
	`https://www.xolaceinc.com/gift/${code}`;
