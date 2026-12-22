/**
 * A kit timer's end notice set again (#1250): when the server's read says it
 * may name the item, or stops letting it. Pure: the caller schedules and
 * cancels. The old notice goes only once the new one is set, so a failed
 * reschedule keeps a timer that rings; except when the name was taken back,
 * where a named notice must not stay, even with nothing to replace it.
 */
export async function replaceNotice(
	previous: Promise<string | null>,
	next: Promise<string | null>,
	nameTakenBack: boolean,
	cancel: (id: string) => Promise<unknown>
): Promise<string | null> {
	const [old, fresh] = await Promise.all([previous, next]);
	if (old && (fresh || nameTakenBack)) {
		await cancel(old).catch(() => undefined);
		return fresh;
	}
	return fresh ?? old;
}
