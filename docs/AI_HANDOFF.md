# VolunteerLink: handoff for an AI assistant

Read this first if you are an AI asked to access, run or change this project. Facts are as of
**1 Dec 2026**. When something here disagrees with the live system, trust the live system and
update this file. Longer history lives in `docs/runbook.md` (every build and deploy step),
`docs/matching.md` (AI matching design) and `docs/api-applications.md` (applications API).

---

## 1. What the project is

- **VolunteerLink:** a platform that connects volunteers in Lebanon with NGO opportunities.
  - It is the CMPS 297U (Cloud Computing) AWS course project.
  - Team: Tarek Kaadan, Malek Takieddine and Ahmad Jaber.
- **Three roles:**
  - **Volunteers:** build a profile, browse, apply and track decisions, and get AI recommendations.
  - **NGOs:** register, wait for admin approval, then post, edit and close opportunities and accept
    or reject applicants. Applicants are ranked best AI match first.
  - **Admins:** approve or reject NGOs and resync the AI matching index.
- **Live site:** https://dkd4jyaiba9x9.cloudfront.net (HashRouter, so routes look like `/#/explore`).
- **Repo:** `ahmadj3000/volunteerLink` on GitHub.

---

## 2. Repository layout

```
frontend/          Production React app (Vite 6, React 19, JS, Tailwind v4, shadcn/ui on Base UI)
  src/App.jsx      Routes and role gating (HashRouter)
  src/aws-config.js  Amplify/Cognito config (pool + client id)
  src/lib/ngo-api.js, volunteer-api.js   fetch wrappers (Bearer access token)
  src/components/  app-shell, bits (Empty/Loading/Notice/StatusBadge/MatchScore/Meta),
                   opportunity-row, page-header, skills-input, date-time-picker, ui/* (shadcn)
  src/pages/tarek/ VolunteerDashboard, Recommendations, OpportunityDetail
  src/pages/malek/ NgoDashboard, OwnOpportunities (NGO dashboard body), PostOpportunity,
                   Opportunities (Explore), AdminDashboard
  src/pages/ahmad/ Applications, Applicants, ApplyButton, Profile
  src/LoginScreen.jsx, SignUpScreen.jsx
frontend-demo/     TypeScript mock-data demo of the UI (port 5174). Reference only, not deployed.
backend/ngo/       FastAPI NGO API (registration, approvals, opportunities, applicant review, sync)
backend/volunteer/ FastAPI Volunteer API (profiles, applications, internal routes, AI matching)
  matching/        embeddings.py (Titan + text building), similarity.py (cosine), service.py
                   (ranking rules), store.py (DynamoDB), routes.py
backend/email_worker/      Lambda: SQS -> SES emails
backend/post_confirmation/ Lambda: Cognito post-confirmation trigger, assigns the group
backend/profile/           Retired first Lambda (kept as history)
infra/bootstrap/   Terraform: S3 state bucket (management account)
infra/org/         Terraform: SCPs (policies/*.json) attached at the Organization
infra/workflow/    Step Functions definitions + IAM policy JSON for the application workflow
scripts/           smoke-test.sh, step4-setup.sh, step4-e2e-test.sh, matching-live-check.ps1, run-ngo-local.py
docs/              runbook.md, matching.md, api-applications.md, poster/, this file
.claude/launch.json  Local preview servers: frontend (5173), frontend-demo (5174), poster (5180)
```

---

## 3. AWS layout

Three accounts in one AWS Organization. **Region: us-east-1 only**, which an SCP enforces.

| Account | ID | CLI profile | Holds |
|---|---|---|---|
| Management | 565950323755 | `vl-mgmt` | Organization, SCPs, budgets, IAM Identity Center |
| NGO | 281780646139 | `vl-ngo` | Cognito, CloudFront + S3 site, NGO API, `vl-ngos`, `vl-opportunities` |
| Volunteer | 170813308606 | `vl-vol` | Volunteer API, applications, AI index, workflow, emails |

**Sign-in:**
- Run `aws sso login --sso-session vl` (SSO session `vl`, the profiles are in `~/.aws/config`).
- Always check `aws sts get-caller-identity` before writing. Resources were once created in the
  wrong account by mistake.
- Pass `--profile` or `AWS_PROFILE`; there is no default profile.

### Request path (both APIs)

1. Browser.
2. API Gateway HTTP API.
3. VPC link.
4. Internal ALB.
5. ECS Fargate task (FastAPI).
6. DynamoDB.

ALBs are internal; an SCP denies internet-facing load balancers. Tasks have a public IP for
outbound traffic only.

### Live resources

| Thing | NGO account | Volunteer account |
|---|---|---|
| API Gateway | `ozb9ner0t1` | `57bc1lggo1` |
| ECS cluster / service | `vl-ngo-cluster` / `vl-ngo-api-service` | `vl-volunteer-cluster` / `vl-volunteer-api-service` |
| Current task definition | `vl-ngo-api:3` (image `vl-ngo-api:v3-matching-sync`) | `vl-volunteer-api:9` (image `vl-volunteer-api:v7-soft-skills`) |
| Rollback task definition | `vl-ngo-api:2` (the revision before the matching sync) | `vl-volunteer-api:8` (image `v6-skills`) |
| ECR repo | `vl-ngo-api` | `vl-volunteer-api` (tags IMMUTABLE: always use a new tag) |
| Logs | `/ecs/vl-ngo-api` | `/ecs/vl-volunteer-api` |
| DynamoDB | `vl-ngos`, `vl-opportunities` | `vl-volunteers`, `vl-applications`, `vl-opportunity-slots`, `vl-opportunity-index`, `vl-volunteer-embeddings` |

- **API URLs:** `https://ozb9ner0t1.execute-api.us-east-1.amazonaws.com` (NGO) and
  `https://57bc1lggo1.execute-api.us-east-1.amazonaws.com` (Volunteer).
- **Cognito (NGO account):**
  - User pool `us-east-1_is9qkiZoh`, app client `vl-web` (`6blnjutulha6k2gr0d1lf5fe9f`).
  - Groups: `admin`, `ngo`, `volunteer`.
  - Sign-up sends only `custom:accountType` (volunteer or ngo). The `vl-post-confirmation` Lambda
    adds the group server-side, so sign-up can never create an admin.
- **Frontend hosting (NGO account):**
  - S3 bucket `vl-frontend-281780646139-us-east-1-an`.
  - CloudFront distribution `E9RPPZQ6B75BA`.
  - Live bundle on 1 Dec: `assets/index-D2pISU1R.js`.

**Environment variables on the task definitions (names only):**
- **NGO:** `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `VOLUNTEER_INTERNAL_API_URL`,
  `VOLUNTEER_CALLER_ROLE_ARN`, `AWS_DEFAULT_REGION`.
- **Volunteer:** `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `NGO_INTERNAL_API_URL`,
  `NGO_CALLER_ROLE_ARN`, `NGO_BACKEND_CALLER_ARN`, `BEDROCK_MODEL_ID=amazon.titan-embed-text-v2:0`,
  `EMBED_DIMENSIONS=512`, `OPPORTUNITY_INDEX_TABLE`, `VOLUNTEER_EMBEDDINGS_TABLE`.

### Cross-account calls

- Each API calls the other through IAM-auth `/internal/*` routes, using STS AssumeRole + SigV4.
- API Gateway stamps the caller ARN into a header. The container accepts exactly one caller role
  (verified: anything else gets 403).
- **NGO to Volunteer:**
  - reads ranked applicants
  - records decisions
  - pushes every opportunity create, edit and close to `PUT /internal/opportunities/{id}`, which
    feeds the AI index
- **Volunteer to NGO:** reads opportunity details.
- **Admin resync:** `POST /admin/opportunities/resync` on the NGO API re-pushes every row.

### Application workflow (Volunteer account, `infra/workflow/`)

1. `POST /applications` writes to `vl-applications`; that write is the only write the API makes.
2. The table stream feeds EventBridge Pipe `vl-applications-pipe`, then bus `vl-applications-bus`.
3. On create:
   - Standard state machine `vl-application-workflow` claims the application (idempotent) and
     emails the NGO.
   - It waits 48 h for a decision (task token), then sends an NGO reminder and waits 48 h more.
   - If there is still no answer, it marks the application expired and emails the volunteer.
4. On a decision, Express state machine `vl-decision-relay` returns the token, and the volunteer is
   emailed the decision. If accepted, an event reminder goes out the day before the start.
5. Emails: `vl-email-queue` (SQS) feeds Lambda `vl-email-worker`, which sends through SES (sandbox:
   only verified recipients).
   - Types: `ngo_new_applicant`, `ngo_reminder`, `decision`, `expired`, `event_reminder`.
   - 3 failed receives move a job to `vl-email-dlq`. Pipe and rule failures go to `vl-events-dlq`.
6. The volunteer's email is looked up in Cognito by `sub` at apply time, never taken from the browser.

### Guardrails (`infra/org/policies`, Terraform, management account)

- `region-lock`: us-east-1 only.
- `baseline`: no leaving the org, no root user, audit logs, backups and the org admin role are protected.
- `cost-guardrails`: no always-on compute, no internet-facing load balancers, no expensive data
  services, no WAF, no provisioned or training Bedrock, Titan embedding models only.

---

## 4. AI matching (the part most likely to need work)

The code is in `backend/volunteer/matching/`; the design is in `docs/matching.md`.

**Embeddings:**
- Model: Amazon Titan Text Embeddings v2, 512 dimensions, normalized.
- Vectors live in DynamoDB (`vl-volunteer-embeddings`, and on `vl-opportunity-index` rows). There
  is no vector database, and ranking is a linear scan.
- Texts come from `embeddings.profile_text` and `embeddings.opportunity_text`:
  - Labelled lines: `Skills:`, `Availability:`, and so on. **Location is not in the text** (since
    `v8-calibrated`); it is applied only as a factor, because in the text it counted twice.
  - The opportunity text ends with an `Availability:` line computed from `startAt` in Beirut time
    (UTC+2, UTC+3 from the last Sunday of March to the last Sunday of October).
- Vectors are made lazily and re-made only when the text hash (`sourceTextHash`) changes.

**Score (code for image `v8-calibrated`; the deploy state is in the table in §3):**

```
credit(skill) = 1 if the volunteer lists it exactly (trim + lower-case), else
                clamp((cos("Skills: <skill>", profile_vector) - 0.30) / (0.40 - 0.30), 0, 1)
share         = mean credit over required skills (1.0 if none are listed)
coverage      = 1 - (1 - share)^2
calibrated    = clamp((cosine(volunteer, opportunity) - 0.15) / (0.55 - 0.15), 0, 1)
score         = calibrated x (0.3 + 0.7 x coverage)
                x 0.85 if the start is outside the volunteer's days/times
                x 0.85 if both locations are given and neither contains the other
```

- **Why calibrate:** raw Titan cosine sits in a narrow band (irrelevant pairs around 0.15–0.30,
  excellent fits around 0.55–0.75), so a perfect fit used to show about 80%, and one penalty pushed it
  under "Strong". A live 5-of-5-skills match with only the day wrong showed 69%; it now shows 85%.
  The calibration runs before the penalties, so a penalty always shows: a wrong day caps a match at 85%.
- **Tuning:** `scripts/matching_calibrate.py` grid-searches every constant above against
  `scripts/matching_calibration_probes.json` (66 probes: per opportunity an ideal volunteer, then one
  change at a time, including bio-less profiles; target bands were written before scoring) and the
  ranking set below.

- **Skill vectors:** stored on the index row as `skillEmbeddings` (made at sync time, kept across
  edits). Missing ones are filled within `MAX_LAZY_SKILL_EMBEDS` per request; until then those
  skills count only on an exact match.
- **Where it applies:** in `recommend()` and in `rank_volunteers()`. Recommendations skip opportunities
  that are closed or already started.
- **Display:** the UI shows `round(score x 100)%`. Tiers in `OpportunityDetail.jsx` (`tierOf`):
  Strong ≥ 70, Good ≥ 55, Fair ≥ 40, otherwise Low.
- **Evaluation:** `scripts/matching_eval.py` with `scripts/matching_eval_data.json` (12 labelled
  volunteers × 16 opportunities, live Titan).

  | | v7 | v8-calibrated |
  |---|---|---|
  | Calibration probes in target | 30/66 | 60/66 |
  | NDCG@3 | 0.959 | 0.969 |
  | Best match first | 12/12 | 12/12 |
  | Right matches: average / shown Low | 61% / 1 | 86% / 0 |
  | Irrelevant: average / shown Good | 16% / 0 | 9% / 0 |

  Run both scripts after any change to the formula:
  `AWS_PROFILE=vl-vol AWS_DEFAULT_REGION=us-east-1 python scripts/matching_eval.py --show` and
  `... python scripts/matching_calibrate.py`.

**Remaining weaknesses:**
1. The evaluation sets are small and labelled by one person.
2. Location is text containment, not distance (Beirut vs Jounieh counts as different, Beirut vs Hamra too).
3. An opportunity that lists no skills is not penalised.
4. A long bio dilutes similarity: on live data, a 3/3-skills volunteer with a full bio showed 83%
   while 2/3-skills volunteers with terse profiles showed 92%. All are "Strong", but the order is off.
5. Soft credit can't fully separate synonyms from nonsense words (median cosine 0.35 vs 0.28), so
   a made-up skill can still earn a little credit.
6. Half-skill matches with a close sibling skill (first aid → CPR) read 91–98%. That's defensible,
   but above the target band.

To run Titan locally against the real code:
- From `backend/volunteer`, set `AWS_PROFILE=vl-vol AWS_DEFAULT_REGION=us-east-1
  BEDROCK_MODEL_ID=amazon.titan-embed-text-v2:0 EMBED_DIMENSIONS=512`.
- Import `matching.embeddings`, `similarity` and `service`.
- `embeddings.new_record(text)` returns `(vector, record)`; `similarity.cosine(a, b)` compares two vectors.

---

## 5. Running and testing

- **Backend tests** (Python 3.13; install `requirements.txt` plus pytest in a venv):
  - `cd backend/volunteer && python -m pytest`: 230 pass.
  - `cd backend/ngo && python -m pytest`: 54 pass.
  - Lambdas: `backend/email_worker`, `backend/post_confirmation`.
- **Frontend:** `cd frontend && npm install && npm run dev` (port 5173).
  - The dev server proxies `/api/ngo` and `/api/volunteer` to the live APIs.
  - `npm run lint` currently shows 0 errors and 4 warnings. `npm run build` must pass.
- **Signing in locally:** use the real Cognito pool (a volunteer, NGO or admin account). Never type a
  user's password for them.
- **Poster:** `docs/poster/volunteerlink-poster.html`.
  - Serve it with the `poster` launch config, or open it directly.
  - Add `?check` to the URL to outline in red any panel whose content overflows.
  - Print to PDF with Edge or Chrome; `@page` is 36 × 24 in.

---

## 6. Deploying

### Frontend (S3 + CloudFront, NGO account)

Run from `frontend/`:

```bash
VITE_NGO_API_URL=https://ozb9ner0t1.execute-api.us-east-1.amazonaws.com \
VITE_VOLUNTEER_API_URL=https://57bc1lggo1.execute-api.us-east-1.amazonaws.com npm run build
export AWS_PROFILE=vl-ngo B=s3://vl-frontend-281780646139-us-east-1-an
aws s3 sync dist/assets $B/assets --cache-control "public,max-age=31536000,immutable"
aws s3 sync dist $B --exclude "assets/*" --exclude index.html
aws s3 cp dist/index.html $B/index.html --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id E9RPPZQ6B75BA --paths "/*"
```

- Both `VITE_*` URLs are required. Without them the hosted app says the API is not configured.
- Don't use `--delete` on the sync. Old hashed assets are harmless and keep open tabs working.
- To check the deploy: `curl -s https://dkd4jyaiba9x9.cloudfront.net/ | grep -o 'index-[^"]*\.js'`
  must show the new bundle name.

### Volunteer backend (ECS, Volunteer account; same pattern for the NGO API in its account)

1. Build: `docker build --platform linux/amd64 --provenance=false -t <acct>.dkr.ecr.us-east-1.amazonaws.com/vl-volunteer-api:<new-tag> .`
   in `backend/volunteer`. Docker Desktop must be running (`%LOCALAPPDATA%\Programs\DockerDesktop`).
2. Push to ECR.
   - **Gotcha:** on this Windows machine `docker login` fails with "The stub received bad data" (the
     credential store). Instead, point `DOCKER_CONFIG` at a temporary folder whose `config.json`
     holds `{"auths":{"<registry>":{"auth":"<base64 of AWS:token>"}}}`, using
     `aws ecr get-login-password`. Push, then delete the folder.
3. Copy the current task definition JSON (`aws ecs describe-task-definition`). Remove the read-only
   fields (`taskDefinitionArn`, `revision`, `status`, `requiresAttributes`, `compatibilities`,
   `registeredAt`, `registeredBy`), change only the image, then `register-task-definition`.
4. `aws ecs update-service --cluster vl-volunteer-cluster --service vl-volunteer-api-service --task-definition <new>`,
   then `aws ecs wait services-stable`.
5. Verify:
   - `/me/profile` without a token returns 401.
   - The logs show 200s.
   - Check the feature itself with a signed-in user, for example through the browser session's
     access token in `localStorage`.
6. Add a runbook entry with the image, task definition, rollback target and verification.

**Git Bash gotchas:**
- Set `MSYS_NO_PATHCONV=1` for arguments like `/ecs/vl-volunteer-api`.
- Write `rm -rf` targets as literal paths, never `$VAR/*`.

---

## 7. Git workflow and rules

- **`main` is protected:** changes must go through a pull request (GitHub rule GH013); direct pushes
  are rejected.
- **Working branch:** `frontend-redesign`. Commit there, push, open a PR into `main`, and merge only
  when the user approves. Never enable auto-merge unless asked.
- **Other branches:** all are already contained in `main`, except `malek-ahmad-FINAL-integration-copy`.
  - Its ranking commit (602e84a) was ported.
  - Its separate plain-CSS redesign (d9eebd6, 7f400e0) was intentionally not merged; its features
    were ported into the shadcn UI.
- **Commits** end with a `Co-Authored-By:` line for the AI that made them. Don't commit secrets or
  `.claude/settings.local.json`. `.claude/launch.json` often has unrelated local edits, so leave
  it out unless asked.
- **Don't publish personal data** (team emails and so on) in new files or PR text.

---

## 8. Frontend conventions (keep the look consistent)

- **Components:** shadcn/ui (base-nova style, Base UI primitives, JS). Add components with the
  shadcn CLI and keep them in `src/components/ui`.
- **Shape:** uniform `rounded-[10px]` corners and `p-[15px]` padding everywhere; cards use
  `--card-spacing: 15px`. Don't reintroduce concentric radius tokens.
- **Colour:** forest green theme. The header band uses the band texture classes in `index.css`.
- **Font:** Geist (`@fontsource-variable/geist`). Icons: lucide-react, which the project already uses.
- **Lists:** opportunity lists use `<OpportunityRow>` inside `-mx-2 grid gap-1` containers.
- **Every value on screen comes from an API.** Demo-only ideas from `frontend-demo` were dropped
  wherever the API doesn't provide the data.
- **`OpportunityDetail` is keyed by `opportunityId`** (a wrapper component) so it resets when the id
  changes. Keep that pattern for any page driven by a route parameter.

---

## 9. Open items and known issues

- **AI matching:** see §4, weaknesses and the planned evaluation.
- **Explore lists started opportunities:** it still shows "open" opportunities whose start has
  passed. Recommendations correctly skip them, and applying is refused. This predates the redesign.
- **Poster:** the team line still says `[Section / semester]`.
- **Not exercised live in this session:** the NGO and admin pages with real NGO or admin accounts,
  and an apply on a future opportunity (none was open at the time).
- **Data:** current live data is mostly test entries ("test", "Ownership permission test", …).
  Don't delete anything without asking.
- **Cost:** about $58 a month if both APIs run 24/7. The two internal ALBs are the main fixed cost.
  Cleanup steps after the course are in the runbook.

---

## 10. Working style the team expects

- Verify before claiming. Run the tests, check the live system, and show the evidence (numbers,
  status codes).
- When asked whether something is complete, check systematically against the code (pages,
  endpoints, workflow), not against a list from memory. Report all gaps at once.
- Ask before outward-facing or hard-to-reverse actions: merging, deploying, deleting, or emailing
  real users through the app (for example, submitting an application).
- Record every AWS change in `docs/runbook.md`: what changed, the resource names, how to roll back,
  and how it was verified.
