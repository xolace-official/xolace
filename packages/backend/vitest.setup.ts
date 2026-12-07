// Backend code logs freely (scheduled-function failures, provider fallbacks).
// In edge-runtime workers every console call is an RPC to the main process, and
// one still pending at worker teardown fails the whole run with
// "Closing rpc while onUserConsoleLog was pending" even when every test passed.
// Silencing console removes the RPC. `vi.spyOn(console, ...)` still works.
// Set TEST_LOGS=1 to see the output while debugging.
if (process.env.TEST_LOGS !== "1") {
	const quiet = () => undefined;
	for (const method of ["debug", "error", "info", "log", "warn"] as const) {
		console[method] = quiet;
	}
}
