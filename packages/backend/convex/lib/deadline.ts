/**
 * What `work` settles to, or `fallback()` if that takes longer than `ms`. `abort`
 * stops the work then, so a provider past its deadline doesn't keep running (or
 * retry) for an answer nobody will read.
 */
export async function within<T>(
	work: Promise<T>,
	ms: number,
	fallback: () => T,
	abort?: AbortController
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<T>((resolve) => {
		timer = setTimeout(() => {
			abort?.abort();
			resolve(fallback());
		}, ms);
	});
	try {
		return await Promise.race([work, expired]);
	} finally {
		clearTimeout(timer);
	}
}
