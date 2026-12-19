# Support kits: online-safety and health-claim duties for user-submitted content

Researched 2026-12-19 for #1186 (map #1181, Support Kits v1). It feeds the review-rules
ticket (#1193).

**This is research, not legal advice.** It reads primary sources to help us ask a
lawyer the right questions and design review so it won't need redoing. Where a duty
depends on facts we haven't settled (where Xolace is established, whether the UK is a
target market) or on reading a statute, it is marked **Lawyer**.

Tags:

- **[V]** checked on the primary source this session (statute text, regulator guidance
  or the code).
- **[S]** secondary only: a search-result excerpt of a primary document we couldn't open
  (Ofcom, ilga.gov and eCFR block automated fetches), or a law-firm or news summary.
- **[U]** unverified.
- **[I]** our inference from the sources, not something a source says.

## The question

What duties does Xolace take on by letting users submit wellbeing content (support kits)
that other users install, in Ghana, the UK and the US? What wording turns "this helped
me" into a health claim?

## Answer in brief

1. **UK.** If the UK is a target market, or Xolace has a significant number of UK users,
   Xolace is a regulated user-to-user service under the Online Safety Act 2023. That is
   true of Xolacer chat and letters already, and kits add a public shelf and a public web
   page. Size doesn't exempt anyone. Every such service owes an illegal-content risk
   assessment, takedown, reporting, complaints and records. Xolace lets 13–17 year-olds
   in and only asks them to declare their age, which the Act says isn't age assurance.
   So it almost certainly also owes the **children's** duties. The biggest one is
   stopping children from meeting suicide, self-harm and eating-disorder content. The
   kit shelf touches exactly that content. A risk assessment must be done **before**
   kits launch, because launching them is a significant change.
2. **Ghana.** No online-content statute like the OSA was found. The duties that bite
   are: **Data Protection Act 2012 (Act 843)**, since health data and data about
   children are special personal data and need consent, and controllers must register;
   the **Electronic Transactions Act 2008 (Act 772)** hosting safe harbour, which needs a
   published takedown address and quick removal; and **Cybersecurity Act 2020
   (Act 1038)** child-abuse-material offences.
3. **US.** Section 230 shields Xolace from liability as publisher of a user's kit. It
   doesn't cover what **Xolace itself** says. Its shelf copy, need categories, "vouched
   by" marks and notifications are Xolace's own claims under the FTC Act. They need
   scientific substantiation if they make health claims, and testimonials never count as
   that evidence. FDA's general-wellness line and Illinois's therapy law turn on the same
   question: does anything claim to treat a disease or condition, or to be therapy?
   California SB 243 and the other AI-companion laws bite on Flux, not on user kits.
4. **Health-claim line, the same in all three countries.** "Helped me relax / sleep
   better / get through exam week" is a wellbeing claim. It becomes a medical or
   health claim once it names a condition or a clinical symptom (anxiety disorder,
   depression, insomnia, panic attacks, PTSD) as the thing being treated, prevented or
   cured. The same happens when it targets people with a diagnosis, uses clinical
   measures, promises results, or presents itself as therapy. Kit titles and need
   categories count, not just the body text.

## What Xolace does today (from the code)

- **Minimum age 13, stated not enforced.** The Terms say "You must be at least 13 years
  old to use Xolace". The privacy policy says it "is not intended for users under 13"
  (`apps/mobile/src/components/shared/legal-content.ts`) [V].
- **Age is self-declared, asked only at 18+ gates.** `age_declarations` holds a
  self-stated date of birth with `source: v.literal("self")` and
  `surface: xolacer_chat | letters` (`packages/backend/convex/schema.ts`) [V]. Store
  age signals (Apple Declared Age Range, Play Age Signals) are planned in
  `docs/plan/exact-age.md` (Open question 4) but not built [V].
- **One gate helper.** `requireAdult` (`packages/backend/convex/age/gate.ts`) refuses
  `13_17` and `under_13` with `age_restricted`. `unknown` is refused or allowed per
  call site. It guards Xolacer chat (`xolacerChat.ts`) and letters (`letters/optIn.ts`,
  `letters/send.ts`) [V]. Everyone else, including 13–17 year-olds and users who never
  stated an age, reaches the rest of the app.
- **Existing reporting.** Letters have a `report` mutation with reasons
  (`letters/received.ts`, `letters/validators.ts`) [V]. Kits will need their own.
- **Prior legal reading.** `docs/research/in-house-chat.md` covers California SB 243,
  Utah HB 452, Illinois HB 1806 and EU AI Act Art. 50 for AI replies [V]. Not repeated
  here.

So, for regulators: **Xolace knowingly admits 13–17 year-olds and can't reliably tell
them apart from adults** [I].

## UK: Online Safety Act 2023

### Is Xolace in scope?

- A user-to-user service is regulated if it "has links with the United Kingdom" and
  isn't exempt (s.4(2)) [V].
- Links exist if:
  - it has "a significant number of United Kingdom users", or
  - UK users "form one of the target markets" (s.4(5)) [V], or
  - it can be used in the UK and there's "a material risk of significant harm" to UK
    individuals (s.4(6)) [V].
- "Significant" has no number in the Act [I]. Ofcom's size tiers only decide which code
  measures apply, not whether the Act does (see below).
- **Xolace is already a user-to-user service.** Xolacer chat and letters carry content
  that one user generates and another encounters, which is the definition in s.55(3)
  [V][I]. Kits add a third surface. They also add a public kit page that anyone with
  the link can open, no account needed.
- **Content the Xolace team publishes isn't regulated user content.** Content "published
  on a service by the provider … or by a person acting on behalf of the provider" is
  provider content (s.55(7)) [V].
  - So team kits are outside the OSA user-content duties [I]. Advertising and consumer
    law still apply to them.
  - Kits from users, Xolacers and partners are user-generated content, unless a partner
    or Xolacer publishes "on behalf of" Xolace. That depends on the contract. **Lawyer.**
- **Deadlines.**
  - A service that becomes regulated now must finish its first illegal-content risk
    assessment and children's access assessment "within the period of three months"
    (Sch. 3 para 4(2)) [V].
  - Before "any significant change to any aspect of a service's design or operation",
    the provider must do a further assessment (s.9(4)) [V]. Children's risk
    assessments have a matching duty (s.11) [I].
  - Ofcom's deadlines for services already running were 16 March 2025 (illegal content),
    16 April 2025 (children's access) and 24 July 2025 (children's risk) [S].
- **Lawyer:** Is the UK a "target market" today (UK pricing, UK store listing, UK
  marketing)? If it is, the duties already apply to chat and letters, not only from
  kits on.

### Duties for every regulated user-to-user service (s.7(2)) [V]

| Duty | Section | What it means for kits |
|---|---|---|
| Illegal-content risk assessment, kept up to date, redone before significant changes | s.9 | Assess kits (and the public page) for priority illegal harms. The relevant one is **encouraging or assisting suicide or serious self-harm** |
| Illegal-content safety duties: proportionate measures to prevent users meeting priority illegal content; "swiftly take down" illegal content once alerted or aware; terms saying how users are protected | s.10(2), (3)(b), (5) [V] | Pre-listing review already prevents. Takedown must also cover installed copies and shared links. Terms of service must describe it |
| Content reporting: users **and affected persons** can "easily report" illegal content (and, if children can access, content harmful to children) | s.20(2)–(4) [V] | A report control on every kit, in the app **and on the public web page**. "Affected persons" include non-users in the UK, such as a parent of a child user (s.20) [V] |
| Complaints procedure | s.21 | Creators can appeal a rejection or takedown. Reporters can complain about how a report was handled |
| Freedom of expression and privacy | s.22(2)–(3) | Review rules must be written down and applied consistently. No silent rejections |
| Records and compliance review | s.23(2)–(6) | Keep the risk assessment and review decisions |

- **Priority offences.** Schedule 7 lists assisting suicide (Suicide Act 1961 s.2) and,
  since 8 January 2026, "encouraging or assisting serious self-harm" (OSA s.184; S.I.
  2025/1352) [V].
- **Ofcom's harm grouping.** Ofcom's June 2026 statement merges the two into one
  "suicide and self-harm" kind of illegal harm for risk assessment and codes [S]. When
  the revised codes come into force isn't confirmed [U].
- **Ofcom's codes scale with size and risk [S].**
  - A "large" service has more than 7 million average monthly UK users.
  - A "multi-risk" service is rated medium or high for two or more kinds of illegal
    harm.
  - Some measures apply to all services: a content-moderation function that reviews
    suspected illegal content (ICU C1), enabling complaints (ICU D1) and acting on them
    (ICU D2).
  - The 2026 consolidated code also lists individual accountability (ICU A2) for all
    services. An earlier draft limited it to large or multi-risk services [S].
  - Xolace isn't large. Whether it is single-risk or multi-risk falls out of its own
    risk assessment [I].
  - **Lawyer / compliance:** read the in-force code (Ofcom PDFs blocked automated
    fetches this session) and list the exact measures for a small single-risk service.

### Children's duties

- **Can children access it?** A provider may conclude children can't access a service
  only "if age verification or age estimation is used … with the result that children
  are not normally able to access it" (s.35(2)) [V]. Self-declaration doesn't count: "A
  measure which requires a user to self-declare their age (without more) is not to be
  regarded as age verification or age estimation" (s.230(4)) [V]. Ofcom says the same:
  self-declaration "is not considered to be highly effective age assurance" [S].
- **Child user condition.** It is met if there is "a significant number of children who
  are users" or the service is "of a kind likely to attract a significant number of
  users who are children". "Significant" includes significant "in proportion" to UK
  users, and is judged on "evidence about who actually uses a service" (s.35(3)–(4))
  [V].
- **For Xolace.** It admits 13+, targets 19–32 year-olds (so 18–19 year-olds sit near
  the line), and has a public web page with no gate. The children's access assessment
  will very likely find children can access it [I]. Whether the child user condition is
  met turns on actual UK under-18 numbers, which we don't measure [I]. **Lawyer:** if
  in doubt, plan for the children's duties.
- **Once likely to be accessed by children [V]:**
  - a children's risk assessment (s.11);
  - proportionate measures to reduce risk to children of different ages (s.12(2));
  - systems that "prevent children of any age from encountering" **primary priority
    content** (s.12(3)(a)).
- **Primary priority content** (s.61) [V] is content that "encourages, promotes or
  provides instructions for":
  - suicide;
  - "an act of deliberate self-injury";
  - an eating disorder or "behaviours associated with an eating disorder";
  - pornographic content is also on the list.
- **Priority content harmful to children** (s.62) [V] includes content encouraging
  someone to "ingest, inject, inhale or in any other way self-administer" a physically
  harmful substance, or a harmful quantity of one (s.62(9)). Bullying, abuse, hate,
  violence and dangerous challenges are on the list too.
  - Children need protection from this kind too, in proportion to risk (s.12(3)(b);
    exact wording not read) [U].
  - Kit items such as sleeping pills, alcohol, "just stop eating after 6" or fasting
    sit here or under eating disorders.
- **Age assurance or a ban in the terms.**
  - Preventing primary priority content "requires a provider to use age verification or
    age estimation (or both)" (s.12(4)) [V].
  - That doesn't apply to a kind of primary priority content the terms of service
    prohibit for all users (s.12(5)) [V].
  - Ofcom: if the service doesn't ban one or more kinds for all users, it must use
    highly effective age assurance where that content is identified (measure PCU B4)
    [S]. The Protection of Children code came into force on 25 July 2025 [S].
  - **For Xolace:** banning suicide, self-harm and eating-disorder promotion or
    instructions for everyone, and enforcing it through pre-listing review, avoids
    building highly effective age assurance for kits [I]. **Lawyer** to confirm.
- **Recovery and coping content.** Ofcom's *Guidance on content harmful to children*
  (April 2025) counts as **not** harmful [S]:
  - healthy coping ideas;
  - where to get help;
  - lived experience without methods or detail.

  It flags as harmful [S]:
  - methods described as easy to do, hide or heal;
  - steps or tools;
  - ED "recovery" posts that list calories, weights, or before and after photos.

  It also warns that detailed recovery journeys can work as instructions for vulnerable
  children [S]. This is the line review needs.

### UK data protection (for kit content and installs)

- UK GDPR Art. 9(1) prohibits processing "data concerning health" unless an exception
  applies, such as "explicit consent … for one or more specified purposes"
  (Art. 9(2)(a)) [V].
- Two kit data flows are health data [I]:
  - A user's installed kits (an "after a panic attack" kit) reveal health information
    about that user. The memory spec already keeps installs private.
  - A creator's published kit, shown with a first name and campus, can reveal the
    creator's own mental health.
- Data a person has "manifestly made public" is another exception (Art. 9(2)(e)) [V].
  It is a weak basis for an app that nudges people to publish [I]. **Lawyer.**
- The ICO Children's code (Age Appropriate Design Code) applies to services likely to be
  accessed by under-18s [U] (not read this session).

### UK health-claim rules

- **MHRA, *Digital mental health technology: qualification and classification*.**
  Version 1.3, last updated 29 July 2026 [V]. Whether a product is software as a
  medical device depends on its intended purpose, as shown in "labelling, instructions
  for use (IFU) and promotional materials (e.g. websites, social media and adverts)",
  and "checking the understanding of typical users and monitoring how a product is
  actually being used" [V].
  - Tracking "a 'clear sports mental performance goal'" is not a medical purpose.
    Tracking "'anxiety levels' over time" is (§6.1.2) [V].
  - "This product helps improve sleep and can prevent common mental health conditions
    such as depression and anxiety" has a medical purpose (Example 3) [V].
  - "This product reduces stress for those with epilepsy" has a medical purpose
    (Example 4) [V].
  - Example 6 [V]: a website that says "well-being" while social media implies it
    "reduces the risk of developing depression" has an *inferred* medical purpose. The
    maker must either regulate it as a device or "remove any inferences to mental health
    conditions".
  - Medical purpose plus "low functionality" (fixed content, "a user choosing a chapter
    in a digital book") is not a medical device. Medical purpose plus "high
    functionality" (interactive or personalised output, AI) is (Figure 4) [V].
- **For Xolace [I].** A kit's items are mostly fixed content. But Xolace's offer of the
  right kit item at the right moment is personalised and AI-driven, which is high
  functionality. So the whole product stays outside device regulation only while
  **nothing Xolace shows or promotes implies a clinical purpose**. A shelf category
  called "Anxiety" or "Depression", or a listed kit titled "Fix your panic disorder", is
  Xolace's labelling. Under Example 6 it can supply the inferred medical purpose.
- **ASA / CAP Code.**
  - User content enters the Code when a marketer has "adopted and incorporated" it.
    Publishing only positive reviews is "likely … excessive moderation". If such content
    makes an efficacy claim, "substantiation rules will apply" (ASA, 13 April 2016) [V].
  - CAP rule 12.1 requires evidence for objective health claims. Rule 12.2 bars
    offering advice, diagnosis or treatment for conditions that need medical
    supervision, unless a suitably qualified professional supervises it [S].
  - Kits shown on the in-app shelf are probably not marketing. A kit Xolace quotes in an
    ad, a store listing or social posts would be [I]. **Lawyer:** does a curated,
    reviewed shelf count as "adopting" user content?

## Ghana

- **Data Protection Act 2012 (Act 843) [V]:**
  - **Registration.** "A data controller who intends to process personal data shall
    register with the Commission" (s.27(1)). An unregistered controller "shall not
    process personal data" (s.53). Registration is renewed "every two years" (s.50).
  - **Notice at collection.** s.27(2) says what the data subject must be told: the
    nature of the data, who collects it, the purpose, whether it's mandatory, and more.
  - **Scope.** The Act applies to a controller "established in this country", or one
    "not established in this country but uses equipment or a data processor carrying on
    business in this country" (s.45).
  - **Special personal data.** A person "shall not process personal data which relates
    to (a) a child who is under parental control … or (b) the religious or
    philosophical beliefs, … health, sexual life …" (s.37(1)), except where
    "processing is necessary" or "the data subject consents" (s.37(2)).
  - **For kits [I]:** a published kit that reveals the creator's mental health, and a
    user's installs, are health data. Data about a 13–17 year-old under parental control
    is special personal data whatever its content. Ghana's Children's Act 1998
    (Act 560) treats under-18s as children [U] (not read).
  - **Lawyer:** is Xolace registered with the Data Protection Commission? Can a minor's
    own consent satisfy s.37(2) for a published kit, or does a parent need to consent?
- **Electronic Transactions Act 2008 (Act 772) [V]:**
  - **Hosting safe harbour.** A host "is not liable for damages arising from information
    stored at the request of the recipient" if it:
    - has no actual knowledge;
    - isn't aware of facts making the problem apparent;
    - "upon receipt of a take-down notification … takes action expeditiously to remove
      or to disable access to the information" (s.92(1)).
  - **Notice address.** The safe harbour applies only if the host "has provided an
    address to receive notifications" or "has an agent for receipt of notification"
    (s.92(2)).
  - **Takedown notices** follow a set form (s.94(2)). The host is "liable for wrongful
    take-down in response to a notification" (s.94(4)). There is no general monitoring
    duty (s.95(1)).
  - **[I]:** pre-listing review means a reviewer *has seen* each listed kit. That makes
    the "no actual knowledge" condition harder to rely on for anything a reviewer missed.
    Review rules should be written so a reviewer's judgment is documented. **Lawyer.**
  - A 2025 bill to replace Act 772 was out for consultation. No evidence it has passed
    [S].
- **Cybersecurity Act 2020 (Act 1038).** Sections 62 onward make producing, possessing
  or sharing child sexual abuse material, cyberstalking of a child and sexual extortion
  offences [S]. Kits are unlikely to carry such material, but kit images and the report
  path must be able to escalate it [I]. No duty for hosts beyond the offences was found
  [S].
- **Health claims in Ghana.** No rule found that covers wellbeing claims by an app.
  Public Health Act 2012 (Act 851) rules on advertising medicines and medical devices
  weren't read [U]. Treat the UK and US line below as the working standard [I].

## US

- **Section 230 (47 U.S.C. §230) [V]:**
  - "No provider or user of an interactive computer service shall be treated as the
    publisher or speaker of any information provided by another information content
    provider" (§230(c)(1)).
  - Good-faith removal of "objectionable" material is protected (§230(c)(2)(A)).
  - But an "information content provider" includes anyone "responsible, in whole or in
    part, for the creation or development of information" (§230(f)(3)). Federal
    criminal law is untouched (§230(e)(1)).
  - **[I]:** Xolace's own words around a kit fall outside the shield. That includes
    need categories, editorial blurbs, "vouched by" marks, offers ("this kit helped
    people like you"), and edits a reviewer makes to a kit. **Lawyer:** does editing a
    user's kit during review make Xolace a co-developer of it?
- **FTC Act §5, *Health Products Compliance Guidance* (Dec 2022) [V]:**
  - "the same legal principles apply to the marketing of any health-related product",
    health apps included.
  - Health benefit claims "require substantiation in the form of competent and reliable
    scientific evidence".
  - Anecdotal evidence and testimonials "are never sufficient to substantiate claims
    about the effects of a health product".
  - Marketers are responsible for implied claims, judged by "net impression", product
    name and images included.
- **Endorsement Guides, 16 CFR 255.2 [V]** (read via the Cornell LII copy; eCFR blocked
  the fetch):
  - Endorsements "will be interpreted as representing that the product is effective for
    the purpose depicted".
  - The advertiser "must possess and rely upon adequate substantiation".
  - "Consumer endorsements themselves are not competent and reliable scientific
    evidence".
  - An endorsement about a key attribute is likely read as the typical result.
  - **For kits [I]:** a creator's "this got me through my panic attacks" is a consumer
    endorsement. It stays a user's statement while Xolace only hosts it. If Xolace
    features it in promotion, it is Xolace's claim. v1's ban on public outcome numbers
    ("helped N") avoids a typicality claim. Keep it.
- **FDA, *General Wellness: Policy for Low Risk Devices*** (issued 6 January 2026,
  superseding 2019) [V]:
  - General-wellness claims "do not make any reference to diseases or conditions". They
    cover "relaxation or stress management", "mental acuity", "self-esteem" and "sleep
    management".
  - Examples of acceptable claims: "promote relaxation or manage stress"; "promote sleep
    management, such as to track sleep trends".
  - Not general wellness: "A claim that a product helps treat an anxiety disorder" and
    "A claim that a product will treat an eating disorder, such as anorexia".
  - A second category allows disease references only as "as part of a healthy lifestyle,
    may help living well with" a chronic condition. Its example: "tracks and records
    your sleep, work and exercise routine which, as part of a healthy lifestyle, may
    help living well with anxiety". This only holds where the healthy-lifestyle link is
    "generally accepted".
  - Software functions "for maintaining or encouraging a healthy lifestyle" and
    "unrelated to the diagnosis, cure, mitigation, prevention, or treatment of a disease
    or condition" are not devices (FD&C Act §520(o)(1)(B), quoted in the guidance).
- **Illinois Wellness and Oversight for Psychological Resources Act** (225 ILCS 155,
  P.A. 104-0054, in force 1 August 2025) [S]:
  - It restricts who may "provide, advertise, or otherwise offer therapy or
    psychotherapy services".
  - It exempts "peer support" and "self-help materials and educational resources" that
    "do not purport to offer therapy or psychotherapy services" (s.35).
  - Fines are up to $10,000 per violation.
  - A kit framed as therapy ("a CBT therapy kit", "your therapist in your pocket") loses
    the self-help exemption [I]. ilga.gov didn't respond, so not read [S].
- **California SB 243 and other AI-companion laws** (Utah HB 452, New York) govern AI
  companions and mental-health chatbots, not user-made content. See
  `docs/research/in-house-chat.md` [V]. They matter for kits only where Flux offers a
  kit item. SB 243's crisis-referral protocol already has to cover those conversations
  [I]. "Kits that make themselves" are drafted by AI from tools the user confirmed.
  Once a user submits one, it's user content under review like any other [I].
- **Children.**
  - COPPA covers under-13s. Xolace's Terms exclude them, and a declared under-13 is
    held (`docs/plan/exact-age.md`) [V].
  - Texas SCOPE Act (HB 18) imposes duties on digital services that let users post
    content to keep known minors from self-harm, suicide and eating-disorder content.
    It is partly enjoined, and a Fifth Circuit ruling of July 2026 left it partly
    blocked [S]. Whether the self-harm content provision (§509.053) is in force is
    unconfirmed [U]. **Lawyer** if Xolace targets Texas.
  - State app-store age laws (Utah, Louisiana, Texas) are covered in
    `docs/plan/exact-age.md`.

## App stores (binding by contract, all markets)

- **Apple 1.2, User-Generated Content [V].** Apps must include "A method for filtering
  objectionable material from being posted", "A mechanism to report offensive content
  and timely responses to concerns", "The ability to block abusive users", and
  "Published contact information".
- **Apple 1.4.1 [V].** Medical apps "should remind users to check with a doctor" and
  face "greater scrutiny" if they "could be used for diagnosing or treating patients".
- **Google Play UGC policy [S].**
  - Users must accept terms that define and prohibit objectionable content before they
    can post.
  - Moderation must be ongoing.
  - Users must be able to report users and content in-app, and reports must be acted on
    promptly.
  - AI-generated content needs in-app flagging.

## Health-claim wording: where "this helped me" crosses the line

A synthesis of FDA, MHRA, FTC, CAP and Illinois [I]. It applies to kit titles, need
categories, descriptions, item text and Xolace's own copy around kits.

| Fine (wellbeing) | Needs care | Out (health or medical claim) |
|---|---|---|
| "What helped me sleep during exams" | "Helped me with my anxiety" (lived experience, no promise; fine in a body, not as a title or category) | "Treats / cures / fixes anxiety, depression, insomnia, panic disorder, PTSD, OCD, ADHD" |
| "For Sunday dread", "after a breakup", "when it's all too much" | "For panic moments" (a symptom: allowed as experience, never with a promise) | "Prevents depression" / "reduces your risk of a breakdown" (MHRA Example 3) |
| "Helped me calm down", "relax", "manage stress" (FDA category 1) | "May help living well with anxiety, as part of a healthy routine" (FDA category 2; only for well-accepted lifestyle links like sleep and exercise) | "For people diagnosed with X" / "for my bipolar" as the kit's purpose (MHRA Example 4) |
| "This worked for me" / "maybe it'll help you" | Numbers about the creator ("I slept 2 hours more") | "Works for everyone", "guaranteed", "clinically proven", "evidence-based" without evidence (FTC) |
| A Xolacer or partner sharing what they do | A partner who is a licensed clinician (needs a credentials check and a "not a treatment" line) | "Therapy", "CBT therapy kit", "your pocket therapist", "instead of meds / your doctor" (Illinois; CAP 12.2; discourages essential treatment) |
| Breathing, grounding, journaling, walking, music, calling a friend | Supplements, herbal remedies, caffeine, fasting (route to a stricter check) | Dosing advice for medicines, alcohol or drugs as coping; anything that encourages stopping prescribed treatment |
| | Scores from standardised measures (PHQ-9, GAD-7) | Using PHQ-9 or GAD-7 to tell users whether a kit suits their "level" (MHRA Table 2 Note 1: points to a clinical purpose) |

Two structural points [I]:

- **Titles and categories carry more weight than body text.** FTC judges by net
  impression, including the product name. MHRA judges by labelling and promotion.
  Xolace's need categories (exams, can't sleep, breakup, Sunday dread) are the right
  kind. Don't add "Anxiety" or "Depression" as shelf categories.
- **First-person experience is safer than a promise.** "I", past tense, no claim it will
  work for others. This keeps a kit a personal account, not an efficacy claim. It also
  fits the map's rule that kits show who made them and never public outcome numbers.

## What this means for kit review

Concrete requirements for the review-rules ticket (#1193). Each one says where it comes
from. Some are legal (UK OSA once in scope, Ghana Act 843 and 772, app stores). Others
are design choices that keep Xolace out of a heavier regime: medical-device rules,
highly effective age assurance, health-claim substantiation.

1. **Do the OSA assessments before kits ship.**
   - Write (or update) the illegal-content risk assessment and the children's access
     assessment. Launching kits is a "significant change" (s.9(4)).
   - Name suicide and self-harm as the main illegal harm, with the public kit page in
     scope.
   - If children can access it (likely), do a children's risk assessment covering
     suicide, self-harm, eating disorders and harmful substances.
   - Keep the records (s.23).
   - Owner: whoever owns compliance. Ask a lawyer first whether the UK is a target
     market today.
2. **Ban primary priority content for everyone, in the terms.**
   - Add to the Terms and kit submission rules: no content that encourages, promotes or
     gives instructions for suicide, self-harm or eating disorders. No content that
     encourages self-administering harmful substances or harmful quantities. Same rule
     for every user, so the s.12(5) carve-out applies and kits need no highly effective
     age assurance.
   - Reviewers apply Ofcom's line: coping ideas, where to get help and lived experience
     without methods are fine; methods, tools, "easy to hide or heal", and calorie,
     weight or before-and-after content are out.
3. **Nothing is listed without a person's review. Record the decision.**
   - Store who reviewed it, when, against which rule version, and the outcome
     (approved, rejected, changes asked).
   - Give rejections a reason the creator sees, with a way to appeal. That covers
     complaints (s.21) and consistent, documented decisions (s.22).
   - Reviewers don't silently rewrite a kit. They send it back. Editing it risks making
     Xolace a co-developer (§230(f)(3)) [I].
4. **Re-review every new version before it lists.** An update a creator publishes to
   installed copies goes through review, so the update path can't slip content past it.
5. **Reporting everywhere a kit appears.**
   - In the app: on the shelf, the kit page and installed kits.
   - On the **public web page**: a report link that works without an account, since
     "affected persons" can report too (s.20).
   - Report reasons include self-harm or suicide, eating disorders, dangerous advice
     (medicines, drugs, alcohol), medical claims, someone else's private information,
     harassment, and child safety.
   - Published contact details and a takedown address (Apple 1.2, Ghana Act 772
     s.92(2)).
   - Block the creator (Apple 1.2).
6. **Takedown that reaches every copy.**
   - Swift removal once Xolace knows (s.10(3)(b); Act 772 s.92(1)(c)).
   - It must cover:
     - the shelf listing;
     - the public link (the page says the kit is unavailable);
     - installed copies: for illegal or primary priority content, the items are removed
       from users' memory as well, which the uninstall path already supports.
   - Escalate child-safety material to the people who report it to authorities (Ghana
     Act 1038; UK priority CSEA offences).
   - Lower-severity takedowns (a medical claim) can leave installed copies while the
     creator fixes it [I].
7. **Under-18s.**
   - Today's gates can't tell 13–17 year-olds from adults (self-declared date of birth,
     only at 18+ gates). Review must assume any listed kit can reach a 13-year-old
     [I].
   - Kits from under-18 creators: decide whether 13–17 year-olds may submit to the shelf
     at all. Recommended: no in v1. Their kits stay private or shareable by link.
     - This avoids publishing a minor's health data (Ghana s.37(1)(a) is special
       personal data whatever the content; UK GDPR Art. 9) and the parental-consent
       question.
     - It needs submission to call the age gate (`requireAdult` with `"ask"`). That
       means a new `surface` value in `age_declarations` for kit submission, an
       additive widening.
   - Partner and Xolacer kits aimed at minors: none in v1 [I].
8. **The health-claim check is a named review step.**
   - Use the wording table above as the reviewer checklist.
   - Titles and categories are held to the strictest column: no condition names as the
     thing a kit treats.
   - No shelf category named after a diagnosis.
   - Medicine, supplement, alcohol or drug items, and items from partners presenting as
     clinicians, go to a stricter reviewer.
9. **Xolace's own copy around kits follows the same line.** Shelf headers,
   notifications, offers and the web page are Xolace's claims (FTC; MHRA Example 6).
   They make wellbeing claims only, never "clinically proven", "therapy" or "treats
   X". Keep v1's ban on public "helped N" numbers.
10. **A standing "not a treatment" line and crisis route.**
    - Every kit page (app and web) says kits are personal tips from people, not medical
      advice or treatment, and points to crisis resources (Apple 1.4.1 spirit; CAP 12.2
      "discouraging essential treatment").
    - Kits never show while the safeguard is engaged (map rule).
11. **Consent and data at submission.**
    - Explicit consent to publish, naming what is shown (first name, campus) and that it
      may reveal the creator's health (UK GDPR Art. 9(2)(a); Ghana s.37(2)(b)).
    - Reviewers reject kits that name or identify third parties.
    - Installs stay private (already a map rule).
    - Confirm Xolace's registration with Ghana's Data Protection Commission
      (s.27, s.53).
12. **Partners.** A written agreement saying whether partners publish as users or on
    Xolace's behalf (s.55(7)), plus a credentials check before any "vouched by" mark.

## Needs a lawyer

1. Is the UK a "target market" (s.4(5)(b)) today? If it is, OSA duties already apply to
   Xolacer chat and letters, and the assessments may be overdue.
2. Does banning primary priority content in the terms plus pre-listing review satisfy
   s.12 for a service that admits 13–17 year-olds without highly effective age
   assurance?
3. The exact Ofcom code measures for a small, single-risk user-to-user service. Ofcom
   PDFs couldn't be fetched this session.
4. Where is Xolace "established" (Act 843 s.45)? Is it registered with the Data
   Protection Commission? Can a minor's own consent satisfy s.37(2)?
5. Does pre-listing review defeat the Act 772 s.92 "no actual knowledge" safe harbour,
   or turn Xolace into a co-developer under §230(f)(3) when a reviewer edits a kit?
6. Does a curated shelf count as "adopting" user content under the CAP Code, or as
   advertising under the FTC Act?
7. Texas SCOPE Act §509.053 status, if Texas is targeted.

## Sources

Checked 2026-12-19.

- Online Safety Act 2023, legislation.gov.uk: [s.4](https://www.legislation.gov.uk/ukpga/2023/50/section/4),
  [s.7](https://www.legislation.gov.uk/ukpga/2023/50/section/7),
  [s.9](https://www.legislation.gov.uk/ukpga/2023/50/section/9),
  [s.10](https://www.legislation.gov.uk/ukpga/2023/50/section/10),
  [s.12](https://www.legislation.gov.uk/ukpga/2023/50/section/12),
  [s.20](https://www.legislation.gov.uk/ukpga/2023/50/section/20),
  [s.35](https://www.legislation.gov.uk/ukpga/2023/50/section/35),
  [s.37](https://www.legislation.gov.uk/ukpga/2023/50/section/37),
  [s.55](https://www.legislation.gov.uk/ukpga/2023/50/section/55),
  [s.61](https://www.legislation.gov.uk/ukpga/2023/50/section/61),
  [s.62](https://www.legislation.gov.uk/ukpga/2023/50/section/62),
  [s.230](https://www.legislation.gov.uk/ukpga/2023/50/section/230),
  [Sch. 3](https://www.legislation.gov.uk/ukpga/2023/50/schedule/3),
  [Sch. 7](https://www.legislation.gov.uk/ukpga/2023/50/schedule/7).
- UK GDPR [Art. 9](https://www.legislation.gov.uk/eur/2016/679/article/9).
- Ofcom (search excerpts only; the site returned 403):
  - [Illegal content codes, guide for services](https://www.ofcom.org.uk/online-safety/information-for-industry/guide-for-services/codes-of-practice)
  - [U2U illegal content code, 9 Sep 2026 consolidation](https://www.ofcom.org.uk/siteassets/resources/documents/online-safety/information-for-industry/illegal-harms/detecting-intimate-image-abuse/illegal-content-codes-of-practice-for-user-to-user-services-9sep2026.pdf?v=425251)
  - [Statement: new priority offences, serious self-harm and cyberflashing](https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/statement-new-priority-offences-serious-self-harm-and-cyberflashing)
  - [Quick guide to Protection of Children Codes](https://www.ofcom.org.uk/online-safety/information-for-industry/guide-for-services/quick-guide-to-childrens-safety-codes)
  - [Protection of Children Code (U2U), in force 25 July 2025](https://www.ofcom.org.uk/siteassets/resources/documents/consultations/category-1-10-weeks/statement-protecting-children-from-harms-online/main-document/protection-of-children-code-of-practice-for-user-to-user-services.pdf?v=403579)
  - [Guidance on content harmful to children](https://www.ofcom.org.uk/siteassets/resources/documents/consultations/category-1-10-weeks/statement-protecting-children-from-harms-online/main-document/guidance-on-content-harmful-to-children.pdf)
  - [Highly effective age assurance FAQ](https://www.ofcom.org.uk/siteassets/resources/documents/online-safety/enforcement/highly-effective-age-assurance--frequently-asked-questions-faq.pdf)
  - [Quick guide to children's risk assessments](https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/quick-guide-to-childrens-risk-assessments)
- MHRA, [Digital mental health technology: qualification and classification](https://www.gov.uk/government/publications/digital-mental-health-technology-qualification-and-classification)
  (v1.3, [PDF](https://assets.publishing.service.gov.uk/media/6866572fadfe29730ea3a9d5/MHRA_guidance_on_DMHT_-_Device_characterisation_regulatory_qualification_and_classification.pdf)).
- ASA: [(User generated) Content is king](https://www.asa.org.uk/news/user-generated-content-is-king.html)
  (verified); [Health: therapies and references to medical conditions](https://www.asa.org.uk/advice-online/health-therapies-and-references-to-medical-conditions.html)
  (search excerpt).
- Ghana:
  - [Data Protection Act 2012 (Act 843)](https://extranet.who.int/cpcd/sites/default/files/public_file_repository/GHA_Ghana_Data-Protection-Act_2012.pdf)
    (WHO-hosted copy of the gazetted Act; the Commission's own site was under
    maintenance)
  - [Electronic Transactions Act 2008 (Act 772)](https://csa.gov.gh/resources/Electronic%20Transactions%20Act.pdf)
    (Cyber Security Authority copy)
  - Cybersecurity Act 2020 (Act 1038): search excerpts only, e.g.
    [CSA](https://www.csa.gov.gh/president_of_fida_leads_cop.php)
- US:
  - [47 U.S.C. §230](https://www.law.cornell.edu/uscode/text/47/230) (LII)
  - [16 CFR 255.2](https://www.law.cornell.edu/cfr/text/16/255.2) (LII)
  - [FTC Health Products Compliance Guidance](https://www.ftc.gov/business-guidance/resources/health-products-compliance-guidance)
  - [FDA General Wellness: Policy for Low Risk Devices (6 Jan 2026)](https://www.fda.gov/media/90652/download)
  - Illinois [P.A. 104-0054](https://ilga.gov/legislation/PublicActs/View/104-0054)
    (not reachable; search excerpts)
  - Texas SCOPE Act status: news reports only, e.g.
    [Bloomberg Law](https://news.bloomberglaw.com/litigation/fifth-circuit-keeps-texas-online-safety-law-partially-blocked)
- App stores:
  - [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
  - [Google Play UGC policy](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en)
    (search excerpt)
