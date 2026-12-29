import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { SWEEP_EVERY_MINUTES } from "./dailyQuotes/schedule";
import { RETENTION_EVERY_HOURS, SWEEP_EVERY_HOURS } from "./letters/rules";
import { retentionRunIntervalHours } from "./privacy/retentionCutoff";

const { CONVEX_ENV } = process.env;
const VALID_ENVS = ["production", "development"] as const;
if (
	CONVEX_ENV !== undefined &&
	!(VALID_ENVS as readonly string[]).includes(CONVEX_ENV)
) {
	throw new Error(
		`Invalid CONVEX_ENV="${CONVEX_ENV}". Expected one of: ${VALID_ENVS.join(", ")} (or leave unset for development).`
	);
}
const isProd = CONVEX_ENV === "production";

const crons = cronJobs();

crons.interval(
	"start waiting gifted Plus months",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.gifts.plusMonth.sweepWaiting,
	{}
);

crons.interval(
	"count reactions to announcements that were missed",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.chat.reactionTotals.sweep,
	{}
);

crons.interval(
	"check abandoned sessions",
	isProd ? { hours: 6 } : { hours: 12 },
	internal.sessions.checkAbandoned,
	{}
);

crons.interval(
	"enforce data retention",
	{ hours: retentionRunIntervalHours(isProd) },
	internal.jobs.dataRetention.enforce,
	{}
);

crons.interval(
	"process account deletions",
	isProd ? { hours: 2 } : { hours: 24 },
	internal.jobs.accountDeletion.purge,
	{}
);

crons.interval(
	"go on erasing chats of deleted accounts",
	{ hours: 2 },
	internal.xolacers.accountDeletion.resume,
	{}
);

crons.interval(
	"retry clerk user deletions",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.jobs.clerkUserDeletion.sweep,
	{}
);

crons.interval(
	"sweep letters",
	isProd ? { hours: SWEEP_EVERY_HOURS } : { hours: 12 },
	internal.letters.sweep.run,
	{}
);

crons.interval(
	"letters retention",
	{ hours: RETENTION_EVERY_HOURS },
	internal.letters.retention.run,
	{}
);

crons.interval(
	"sweep talk provider copies",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.talk.provider.sweep,
	{}
);

crons.interval(
	"sweep open talk time",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.talk.time.sweep,
	{}
);

// Release the holds of pieces stuck past their deadline: a scheduled action
// runs at most once, so nothing else would.
crons.interval(
	"sweep stuck pieces",
	isProd ? { minutes: 5 } : { hours: 1 },
	internal.pieces.failure.sweep,
	{}
);

// A message whose check and fallback never ran would wait for good.
crons.interval(
	"release stuck chat messages",
	isProd ? { minutes: 1 } : { minutes: 5 },
	internal.chat.moderation.check.releaseStuck,
	{}
);

crons.interval(
	"delete what chat no longer keeps",
	{ hours: 24 },
	internal.chat.moderation.retention.run,
	{}
);

crons.interval(
	"record when chat went on",
	isProd ? { minutes: 1 } : { minutes: 5 },
	internal.chat.cutover.record,
	{}
);

crons.interval(
	"review kits whose content is gone",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.kits.goneContent.sweep,
	{}
);

// A batch that failed schedules no next one, so nothing else would. A copy's
// tools count, whichever way it went.
crons.interval(
	"finish kit takedowns that stopped",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.kits.takedown.resume,
	{}
);

crons.interval(
	"sweep xolacer index",
	isProd ? { hours: 24 } : { hours: 72 },
	internal.ai.xolacers.embed.sweepIndex,
	{}
);

crons.interval(
	"sweep memory cost request log",
	isProd ? { hours: 24 } : { hours: 72 },
	internal.memory.costLedger.sweepRequestLog,
	{}
);

crons.interval(
	"build memory profiles",
	isProd ? { minutes: 10 } : { hours: 1 },
	internal.memory.profile.claimBuilds,
	{}
);

crons.interval(
	"check gentle return notifications",
	isProd ? { hours: 6 } : { hours: 24 },
	internal.jobs.notificationTriggers.checkGentleReturn,
	{}
);

crons.interval(
	"check pattern nudge notifications",
	isProd ? { hours: 1 } : { hours: 12 },
	internal.jobs.notificationTriggers.checkPatternNudge,
	{}
);

crons.interval(
	"sweep xolacer conversations",
	isProd ? { hours: 6 } : { hours: 72 },
	internal.xolacerChat.sweep,
	{}
);

crons.interval(
	"rest quiet xolacer chats",
	isProd ? { hours: 6 } : { hours: 72 },
	internal.xolacers.quiet.sweep,
	{}
);

crons.interval(
	"expire xolacer requests",
	isProd ? { hours: 1 } : { hours: 72 },
	internal.xolacers.expiry.sweep,
	{}
);

crons.cron(
	"audit reflection rank aggregate",
	"0 4 * * 1",
	internal.jobs.rankAudit.audit,
	{}
);

crons.cron(
	"count weekly emotion cohorts",
	"0 4 * * 1",
	internal.jobs.cohortCounts.compute,
	{}
);

crons.cron(
	"round kit numbers for their makers",
	"0 4 * * 1",
	internal.kits.statsSnapshot.take,
	{}
);

crons.cron(
	"flag crises near stress experiments",
	"45 23 * * *",
	internal.kits.watchCrises.sweep,
	{}
);

crons.cron(
	"nightly daily quotes",
	"0 0 * * *",
	internal.jobs.quotesGenerator.generateForNextBatch,
	{ cursor: null }
);

crons.interval(
	"send daily quote pushes",
	{ minutes: SWEEP_EVERY_MINUTES },
	internal.dailyQuotes.push.sweep,
	{}
);

crons.interval(
	"send event check-ins",
	isProd ? { minutes: 15 } : { hours: 1 },
	internal.kits.checkInHint.sweep,
	{}
);

crons.interval(
	"check telegram webhook",
	{ hours: 24 },
	internal.outreach.telegram.bot.checkWebhook,
	{}
);

crons.interval(
	"purge revoked telegram links",
	{ hours: 24 },
	internal.outreach.telegram.lifecycle.purgeRevoked,
	{}
);

crons.interval(
	"clean up sent emails",
	{ hours: 24 },
	internal.outreach.email.retention.cleanup,
	{}
);

crons.interval(
	"purge old inbound events",
	{ hours: 24 },
	internal.outreach.telegram.retention.purgeOldInbound,
	{}
);
crons.interval(
	"requeue stuck inbound events",
	{ minutes: 5 },
	internal.outreach.telegram.retention.requeueStuck,
	{}
);

export default crons;
