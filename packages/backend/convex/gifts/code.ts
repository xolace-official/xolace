/** Made in an action, where `crypto.getRandomValues` is the platform's own, not a mutation's seeded generator. */
import {
	GIFT_CODE_ALPHABET,
	GIFT_CODE_GROUP as GROUP,
	GIFT_CODE_LENGTH as LENGTH,
} from "../lib/shared";

const UNBIASED_BELOW =
	Math.floor(256 / GIFT_CODE_ALPHABET.length) * GIFT_CODE_ALPHABET.length;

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

export const giftLink = (code: string) =>
	`https://www.xolaceinc.com/gift/${code}`;
