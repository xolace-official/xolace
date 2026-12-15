import { httpRouter } from "convex/server";
import { chatCompletions } from "./ai/talk/chatCompletions";
import { PACKS_WEBHOOK_PATH, packWebhook } from "./credits/packs";
import { GIFT_LOOKUP_PATH, giftLookup } from "./gifts/lookup";
import { lanternPreview, PREVIEW_PATH } from "./library/preview";
import {
	EMAIL_LINK_PATH_PREFIX,
	openAppFromEmail,
} from "./outreach/email/appLinks";
import { EMAIL_LOGO_PATH, emailLogo } from "./outreach/email/logo";
import { RESEND_WEBHOOK_PATH, resendWebhook } from "./outreach/email/webhook";
import { APP_LINK_PATH_PREFIX, openApp } from "./outreach/telegram/appLinks";
import { TELEGRAM_WEBHOOK_PATH } from "./outreach/telegram/botApi";
import { telegramWebhook } from "./outreach/telegram/webhook";
import { revenuecat } from "./revenuecat";
import { streamEvents } from "./streamWebhook";
import { postCallWebhook } from "./talk/provider";

const http = httpRouter();

// Stream Chat event webhook — currently `message.new` only. Registered against
// the environment's Stream app by `bun stream:webhook`; the handler verifies
// the HMAC itself, so the route needs no protection of its own.
http.route({
	handler: streamEvents,
	method: "POST",
	path: "/webhooks/stream",
});

// Companion talk brain: the ElevenLabs agent's Custom LLM (base URL
// `<site>/v1`). Checks the shared secret itself.
http.route({
	handler: chatCompletions,
	method: "POST",
	path: "/v1/chat/completions",
});

// ElevenLabs post-call webhook (#595): DELETEs their copy of a talk.
// Verifies the ElevenLabs-Signature HMAC itself.
http.route({
	handler: postCallWebhook,
	method: "POST",
	path: "/webhooks/elevenlabs",
});

// Telegram bot updates (#765). Checks X-Telegram-Bot-Api-Secret-Token against
// the hash `configureBot` stored, and answers 401 on a deployment with no bot.
http.route({
	handler: telegramWebhook,
	method: "POST",
	path: TELEGRAM_WEBHOOK_PATH,
});

// The bot's "Open Xolace" and "Support resources" buttons (#768): a redirect
// into the app's scheme, which Telegram's URL buttons can't open directly.
http.route({
	handler: openApp,
	method: "GET",
	pathPrefix: APP_LINK_PATH_PREFIX,
});

// Links in an email (#915): the same redirect into the app's scheme, which
// mail clients won't open themselves. Records nothing.
http.route({
	handler: openAppFromEmail,
	method: "GET",
	pathPrefix: EMAIL_LINK_PATH_PREFIX,
});

// The welcome's logo (#918): served here so no email loads an image from
// anyone else. Records nothing.
http.route({
	handler: emailLogo,
	method: "GET",
	path: EMAIL_LOGO_PATH,
});

// Resend's delivery events (#916): a hard bounce or a spam complaint stops
// that person's email. The component verifies the Svix signature against
// RESEND_WEBHOOK_SECRET; opens and clicks are never recorded.
http.route({
	handler: resendWebhook,
	method: "POST",
	path: RESEND_WEBHOOK_PATH,
});

// The marketing site's public reads. The website reads server-side with no
// one signed in, so the next public read follows the two below
// (`library/preview.ts`, `gifts/lookup.ts`): the route calls an internal
// function whose `returns` validator is the allow-list. A lookup by a secret
// (a gift code) takes it in a POST body, never the URL, and only from the
// website: it checks a shared bearer secret, fails closed when that is
// unset, and keys a per-visitor bucket on an HMAC of the address the site
// passes on (never the address), with a shared backstop behind it. Every
// try counts, right or wrong, before the lookup reads, and every miss
// answers alike.

// Lantern share previews for xolaceinc.com/lantern/<slug> (read server-side by
// the website): public fields of a live entry only, never its body.
http.route({
	handler: lanternPreview,
	method: "GET",
	path: PREVIEW_PATH,
});

// The gift page at xolaceinc.com/gift/<code> (#1037), read server-side by
// the website with no one signed in: what the gift gives, its signature and
// whether it can still be claimed. The code goes in a POST body, out of
// request logs. Checks the GIFT_LOOKUP_SECRET bearer itself; limited per
// visitor, then by a shared backstop.
http.route({
	handler: giftLookup,
	method: "POST",
	path: GIFT_LOOKUP_PATH,
});

// RevenueCat's second webhook integration, for credit packs only (#968):
// checks Authorization against REVENUECAT_PACKS_WEBHOOK_AUTH and grants a
// one-time pack purchase once it is verified with RevenueCat's REST API.
http.route({
	handler: packWebhook,
	method: "POST",
	path: PACKS_WEBHOOK_PATH,
});

// Mounts POST /webhooks/revenuecat — the component verifies the
// Authorization header against REVENUECAT_WEBHOOK_AUTH, ingests all
// 18 RC event types, and fires the lifecycle hooks in convex/premium.ts.
revenuecat.registerRoutes(http);

export default http;
