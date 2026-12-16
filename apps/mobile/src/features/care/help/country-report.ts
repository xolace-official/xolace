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
