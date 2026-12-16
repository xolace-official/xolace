/**
 * The region this device should report now, or null. A region this device
 * already reported for this account (`reported`, `account:REGION`) isn't
 * sent again, even if the stored country has since changed: another device
 * on the account wrote its own, and answering it would make the two devices
 * overwrite each other forever.
 */
export function regionToReport({
	accountId,
	region,
	reported,
	stored,
}: {
	accountId: string | null | undefined;
	region: string | null | undefined;
	reported: string | null;
	stored: string | undefined;
}): string | null {
	if (!(accountId && region)) {
		return null;
	}
	const upper = region.toUpperCase();
	if (upper === stored || reported === `${accountId}:${upper}`) {
		return null;
	}
	return upper;
}

/**
 * How long to wait before trying a failed report again, by how many times it
 * has failed; null once it has failed this often. Offline isn't a failure
 * (Convex holds the write), so a failure is the backend refusing it, and
 * trying forever would only repeat the refusal.
 */
export function countryRetryIn(failures: number): number | null {
	return COUNTRY_RETRY_MS[failures - 1] ?? null;
}

const COUNTRY_RETRY_MS = [5000, 30_000, 120_000];
