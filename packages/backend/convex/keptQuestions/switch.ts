/**
 * The one server-side switch for the kept question: the Convex env var
 * `KEPT_QUESTIONS_ENABLED`, on only as `true`. Off, nothing is offered or kept and
 * one already waiting doesn't show, on every app that is out.
 */
export const keptQuestionsEnabled = (): boolean =>
	process.env.KEPT_QUESTIONS_ENABLED?.trim().toLowerCase() === "true";
