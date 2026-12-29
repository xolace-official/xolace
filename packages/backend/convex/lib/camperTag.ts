const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const LENGTH = 4;

const MAX_ATTEMPTS = 100;

function draw() {
	let tag = "";
	for (let i = 0; i < LENGTH; i++) {
		tag += CHARS[Math.floor(Math.random() * CHARS.length)];
	}
	return tag;
}

export function generateCamperTag(
	taken: Iterable<string> = [],
	preferred?: string
): string {
	const excluded = new Set(taken);
	if (preferred && !excluded.has(preferred)) {
		return preferred;
	}
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const tag = draw();
		if (!excluded.has(tag)) {
			return tag;
		}
	}
	throw new Error(`No free camper tag after ${MAX_ATTEMPTS} draws`);
}

export function legacyCamperTag(conversationId: string): string {
	return conversationId.slice(-LENGTH).toUpperCase();
}

export function camperName(tag: string): string {
	return `Camper ${tag}`;
}

export const GENERIC_CAMPER_NAME = "Camper";

/** What takes the place of anyone's name once their account is deleted. */
export const DELETED_NAME = "Deleted account";

export function camperTagOf(row: { _id: string; camperTag?: string }): string {
	return row.camperTag ?? legacyCamperTag(row._id);
}
