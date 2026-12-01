# VolunteerLink — console runbook

Everything here is built by hand in the console, in **us-east-1**. Terraform only manages `infra/` (state bucket, SCPs, and later the CloudTrail org trail and the cross-account EventBridge and STS setup). **Rule:** never edit a Terraform-managed resource in the console, and never import a console resource into Terraform.

Log the date and your name under each section when you build it, so we can rebuild if something breaks.

**Infra done:** bootstrap (state bucket `vl-tfstate-565950323755`), org (SCPs incl. `p-gxgat3bx` EC2 deny, `p-wzsuwzee` region deny; both verified with explicit-deny tests). Ahmad, 18 Nov 2026.

---

## Slice 1: Cognito → API → Lambda → DynamoDB ✅ (smoke test passed 19 Nov 2026)

> **Superseded 25 Nov 2026:** the profile API now runs on ECS. See
> "Volunteer backend on ECS" below. Sections C–D describe the retired Lambda.

Sign in at https://d-90666455e0.awsapps.com/start. Console labels shift a little over time, so if a name below doesn't match exactly, look for the closest one.

**Values for slice 1**
- User pool ID: `us-east-1_is9qkiZoh` (NGO account)
- App client ID: `6blnjutulha6k2gr0d1lf5fe9f`
- Volunteer API invoke URL: `https://57bc1lggo1.execute-api.us-east-1.amazonaws.com`
- Table: `vl-volunteers` (Volunteer account) — **hyphen, not underscore**

### A. DynamoDB table (Volunteer account)
1. DynamoDB → **Create table**
   - Name: `vl-volunteers`
   - Partition key: `volunteerId` (String). This holds the Cognito `sub`.
   - Table settings: **Customize** → Capacity mode **On-demand**. Leave encryption on **Owned by Amazon DynamoDB** (free).
2. After it's created: table → **Backups** tab → **Point-in-time recovery** → Edit → **Enable**.

### B. Cognito user pool (NGO account)
1. Cognito → **Create user pool**
   - Application type: **Single-page application (SPA)**, app name `vl-web`
   - Sign-in identifiers: **Email**. Required attributes: `email`.
   - Create. Rename the pool to `vl-users` if the console lets you.
2. Pool → **Authentication methods** → Password policy → **Custom**: min length 10, uppercase, lowercase and numbers required, symbols not required.
3. Pool → **App clients** → `vl-web` → Edit:
   - Auth flows: `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, plus `ALLOW_USER_PASSWORD_AUTH` (for the CLI smoke test only; remove it before the demo). Untick the default `ALLOW_USER_AUTH` (choice-based sign-in), we don't use it.
   - Access and ID token expiry: 1 hour. Refresh token: 30 days.
   - Prevent user existence errors: **on**. No client secret.
4. Pool → **Groups** → create `admin` (precedence 1), `ngo` (2) and `volunteer` (3).
5. Write down the **User pool ID** (`us-east-1_...`) and the **Client ID**.

### C. Lambda role and log group (Volunteer account)
1. CloudWatch → Log groups → **Create**: `/aws/lambda/vl-profile`, retention **14 days**. Creating it first stops it from defaulting to "never expire".
2. IAM → Roles → **Create role** → AWS service → **Lambda** → skip managed policies → name `vl-profile-fn`.
3. Role → Add permissions → **Create inline policy** → JSON → name it `vl-profile-fn`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
      "Resource": "arn:aws:dynamodb:us-east-1:170813308606:table/vl-volunteers"
    },
    {
      "Effect": "Allow",
      "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
      "Resource": "arn:aws:logs:us-east-1:170813308606:log-group:/aws/lambda/vl-profile:*"
    }
  ]
}
```

### D. Lambda function (Volunteer account)
1. Lambda → **Event Functions** (not Web Functions) → **Create function** → Author from scratch
   - Name `vl-profile`, runtime **Python 3.13**, architecture **arm64**
   - Execution role: **Use an existing role** → `vl-profile-fn`
2. Code tab: replace the contents of `lambda_function.py` with `backend/profile/handler.py` → **Deploy**. The handler stays `lambda_function.lambda_handler`.
3. Configuration → **Environment variables**: `TABLE_NAME` = `vl-volunteers`
4. Configuration → **General**: memory 256 MB, timeout 10 s.

### E. HTTP API (Volunteer account)
1. API Gateway → **Create API** → **HTTP API** → Build
   - Integration: Lambda → `vl-profile`. Name: `vl-volunteer-api`.
   - Routes: `GET /me/profile` and `PUT /me/profile`, both to `vl-profile`
   - Stage: `$default`, auto-deploy on
2. **Authorization** → Manage authorizers → Create → **JWT**
   - Name `cognito-jwt`, identity source `$request.header.Authorization`
   - Issuer: `https://cognito-idp.us-east-1.amazonaws.com/<USER_POOL_ID>`
   - Audience: `<CLIENT_ID>`
   - Attach it to **both** routes.
3. **CORS**: origin `http://localhost:5173`, headers `authorization,content-type`, methods `GET,PUT,OPTIONS`, max age 3600.
4. **Throttling** (Protect → Throttling, or Stages → `$default`): burst 20, rate 10.
5. Write down the **Invoke URL**.

### F. Test it

**Bash (Git Bash / Mac / Linux):**

```bash
export POOL_ID=us-east-1_xxxx CLIENT_ID=xxxx API=https://xxxx.execute-api.us-east-1.amazonaws.com
./scripts/smoke-test.sh you+vltest@gmail.com 'Passw0rdTest'
```

**PowerShell (Windows), same steps by hand:**

```powershell
aws sso login --sso-session vl
$POOL_ID   = "us-east-1_is9qkiZoh"
$CLIENT_ID = "6blnjutulha6k2gr0d1lf5fe9f"
$API       = "https://57bc1lggo1.execute-api.us-east-1.amazonaws.com"
$EMAIL     = "you+vltest@gmail.com"
$PW        = "Passw0rdTest"

# 1. create + confirm a test user (skip if it already exists)
aws cognito-idp sign-up --client-id $CLIENT_ID --username $EMAIL --password $PW --user-attributes Name=email,Value=$EMAIL --profile vl-ngo --no-cli-pager
aws cognito-idp admin-confirm-sign-up --user-pool-id $POOL_ID --username $EMAIL --profile vl-ngo --no-cli-pager
aws cognito-idp admin-get-user --user-pool-id $POOL_ID --username $EMAIL --profile vl-ngo --no-cli-pager --query UserStatus   # want "CONFIRMED"

# 2. token + 401 check
$TOKEN = aws cognito-idp initiate-auth --client-id $CLIENT_ID --auth-flow USER_PASSWORD_AUTH --auth-parameters USERNAME=$EMAIL,PASSWORD=$PW --query "AuthenticationResult.AccessToken" --output text --profile vl-ngo --no-cli-pager
curl.exe -s -o NUL -w "no token: %{http_code}`n" "$API/me/profile"   # want 401

# 3. save + read profile
$H = @{ Authorization = "Bearer $TOKEN" }
$BODY = '{"fullName":"Test User","location":"Beirut","skills":["first aid","driving"],"availability":["weekends","emergency"]}'
Invoke-RestMethod -Method Put -Uri "$API/me/profile" -Headers $H -ContentType "application/json" -Body $BODY | ConvertTo-Json
Invoke-RestMethod -Method Get -Uri "$API/me/profile" -Headers $H | ConvertTo-Json
```

You should get a 401 without a token, then your profile back from both the PUT and the GET.

**Common errors**
- **401 with a token:** wrong issuer or audience, or a trailing `/` in the issuer. Or the token expired (1 hour), so get a new one.
- **`{"message": "internal error"}` (500):** the Lambda ran and crashed. Read the logs: `aws logs tail /aws/lambda/vl-profile --since 15m --profile vl-vol --no-cli-pager`. Usually it's a missing or misspelled `TABLE_NAME` or a typo in the role policy. (19 Nov: `TABLE_NAME` was `vl_volunteers` with an underscore, which caused an AccessDenied. Fixed.)
- **`admin-confirm-sign-up` hangs:** Ctrl+C, check with `admin-get-user`, run it again.
- **AccessDenied mentioning "service control policy":** you're outside us-east-1.

**Before the demo:** remove `ALLOW_USER_PASSWORD_AUTH` from the `vl-web` app client.

Built by: Ahmad  Date: 18–19 Nov 2026


---

## Opportunities schema — agreed interface (planned)

Defined by: Malek Takieddine
Date: 20 Nov 2026
Status: Proposed; not deployed

Account: NGO (281780646139)
Region: us-east-1
Table: vl-opportunities
Partition key: opportunityId (String)

| Field | Type | Purpose |
|---|---|---|
| opportunityId | String | Backend-generated UUID |
| ngoId | String | Owning NGO; assigned and checked by backend |
| title | String | Opportunity title |
| description | String | Activities and requirements |
| location | String | Location in Lebanon |
| skills | List of strings | Required skills, lowercase and deduplicated |
| startAt | String | Start time in UTC, ISO 8601 |
| endAt | String | End time in UTC, ISO 8601 |
| capacity | Number | Maximum accepted volunteers |
| status | String | open, closed, or cancelled |
| isCrisis | Boolean | Urgent crisis-response opportunity |
| createdAt | String | Backend-generated UTC timestamp |
| updatedAt | String | Backend-generated UTC timestamp |

Only approved NGOs may create opportunities.
The backend enforces ownership for updates.
AI embeddings are managed separately by Tarek; clients cannot set them.
Application decisions and accepted-slot tracking are coordinated with Ahmad.


---

## Frontend — Cognito login

Built by: Malek Takieddine
Date: 21 Nov 2026

- Created React frontend with Vite in frontend/.
- Installed aws-amplify and react-router-dom.
- Configured existing Cognito pool us-east-1_is9qkiZoh
  and app client 6blnjutulha6k2gr0d1lf5fe9f.
- Implemented sign-in, new-password challenge, and sign-out.
- Created a manually verified Cognito test user.
- Verified initial sign-in and temporary-password replacement locally
  at http://localhost:5173.
- No Lambda or ECS backend is involved in this login flow.

Remaining: session restoration after refresh, role-aware routing,
and frontend deployment to S3/CloudFront.
---

## Frontend shell and volunteer role verification

Built by: Malek Takieddine
Date: 21 Nov 2026
AWS account: NGO — 281780646139
Region: us-east-1

- Added session restoration, sidebar navigation, and HashRouter routes.
- Created separate page folders for Malek, Ahmad, and Tarek.
- Assigned the existing test user to the Cognito volunteer group.
- Signed out and back in to obtain tokens containing the group.
- Verified volunteer navigation appears.
- Verified /#/admin redirects the volunteer to /#/.
- Production build and ESLint passed.

Pages remain placeholders pending backend integration.
Frontend route guards do not replace backend authorization.
S3/CloudFront hosting is not yet deployed.

## Frontend hosting — Malek Takieddine — 2026-11-21

Account: NGO (281780646139)
S3 region: us-east-1
Built manually through the AWS console.

### Resources and settings
- S3 bucket: vl-frontend-281780646139-us-east-1-an
- Uploaded frontend/dist contents to the bucket root.
- CloudFront distribution: E9RPPZQ6B75BA
- Default root object: index.html
- Viewer protocol policy: Redirect HTTP to HTTPS.
- WAF and Origin Shield disabled.
- Billing: pay-as-you-go.
- Bucket policy grants cloudfront.amazonaws.com s3:GetObject
  only for this distribution's source ARN:
  arn:aws:cloudfront::281780646139:distribution/E9RPPZQ6B75BA

### Verification
- Hosted frontend loaded through CloudFront.
- Cognito sign-in succeeded; volunteer navigation appeared.
- Direct unsigned S3 request to index.html returned AccessDenied.
- Confirmed HTTP-to-HTTPS redirect is selected in CloudFront.

### Remaining work
- Pages remain placeholders pending backend API integration.
- Frontend route guards do not replace backend authorization.

## Opportunities table — Malek Takieddine — 2026-11-21

Built manually in the AWS console.
Account: NGO (281780646139)
Region: us-east-1

- Table: vl-opportunities
- Partition key: opportunityId (String)
- No sort key or secondary indexes.
- Capacity: On-demand.
- Table class: DynamoDB Standard.
- Encryption: AWS-owned key.
- Enabled point-in-time recovery with a 35-day recovery period.
- Verified table Active and PITR On.
- PITR incurs additional charges.
- Backend integration is not yet implemented.

## NGO backend container — Malek Takieddine — 2026-11-22

- Created FastAPI backend in backend/ngo/.
- Added Dockerfile using Python 3.13 and a non-root application user.
- Built local image: vl-ngo-api:dev.
- Ran the container with port 8000 bound to localhost.
- Verified GET /health returned:
  {"status":"ok","service":"vl-ngo-api"}

Local verification only. Not deployed to ECS.
Cognito authorization and DynamoDB integration are not implemented yet.

## NGO backend authentication — Malek Takieddine — 2026-11-22

- Added Cognito access-token verification to the Docker backend.
- Checks RS256 signature using the pool's published signing keys,
  token expiry, issuer, token_use=access, and app client_id.
- GET /health remains public.
- GET /me requires a valid access token and returns userId and groups.
- Added a local Vite proxy to the backend.
- Added a development-only frontend authentication test button.

Verified:
- Request without a token was rejected.
- Signed-in frontend request succeeded and returned the test user's
  Cognito sub and volunteer group.
- Frontend production build and ESLint passed.

Role authorization and DynamoDB integration are not implemented yet.
Backend is local only; not deployed to ECS.

## Backend role checks — Malek Takieddine — 2026-11-22

- Added group-protected GET /ngo/access and GET /admin/access.
- Groups come from the verified Cognito access token.
- Tested with the volunteer account:
  - /me succeeded.
  - /ngo/access rejected access: ngo role required.
  - /admin/access rejected access: admin role required.
- Added development-only frontend buttons for these checks.

NGO/admin successful-access tests remain pending.
NGO approval and opportunity ownership checks are not implemented yet.

## Successful role-access tests — Malek Takieddine — 2026-11-22

- Created separate Cognito test users in the ngo and admin groups.
- Verified the NGO user's /ngo/access request succeeded.
- Verified the admin user's /admin/access request succeeded.
- Earlier volunteer tests rejected both restricted routes.
- Group membership alone does not constitute NGO approval.

## NGO registration and approval — Malek Takieddine — 2026-11-22

### AWS resources
- Created vl-ngos manually in NGO account 281780646139, us-east-1.
- Partition key: ngoId (String); no sort key.
- Capacity: On-demand; encryption: AWS-owned key.
- Created local development role vl-ngo-dev.
- Trust policy permits the existing NGO SSO administrator role to assume it.
- Inline policy vl-ngo-dev-data allows GetItem, PutItem, UpdateItem,
  and Scan on vl-ngos and vl-opportunities only.
- Configured CLI profiles vl-ngo and vl-ngo-dev.
- Verified assumed-role identity and DynamoDB access from Docker.

### Implementation
- GET /ngo/registration: NGO reads its own registration.
- POST /ngo/registration: creates a pending registration.
- ngoId comes from the verified Cognito sub.
- Client-supplied status and unknown fields are rejected.
- Conditional creation prevents overwriting an existing registration.
- GET /admin/ngos: admin-only listing, paginated.
- PATCH /admin/ngos/{ngoId}: admin approves or rejects a pending NGO.
- Records reviewer identity and review timestamp.
- Prevents self-review and repeat review of an already decided registration.
- Connected NGO and admin dashboards.
- Added scripts/run-ngo-local.py to pass temporary limited-role
  credentials to Docker without writing them to project files.

### Verification
- NGO registration submitted successfully.
- Admin approval succeeded.
- NGO dashboard retrieved approved status from DynamoDB.
- Frontend production build and ESLint passed.

### Remaining
- Rejection flow and additional authorization/validation tests.
- Registration editing and resubmission.
- Opportunity posting with backend approval and ownership enforcement.
- ECS deployment; backend currently runs locally in Docker.
- Updated frontend has not been uploaded to S3/CloudFront.

## Opportunity posting — Malek Takieddine — 2026-11-22

- Added an opportunity form to the approved NGO dashboard.
- Backend requires the ngo group and checks saved NGO approval.
- Backend assigns the opportunity ID, owner, status, and timestamps.
- Validates fields, capacity, and future start/end dates.
- Converts dates to UTC before storing them in vl-opportunities.
- Supports an urgent crisis-response flag.

Verified:
- Approved NGO posted "Animal shelter support" successfully.
- Frontend production build and ESLint passed.

Restricted posting tests remain pending.
Opportunity listing, editing, and closing are not implemented yet.
Backend remains local; not deployed to ECS.

## Opportunity browsing — Malek Takieddine — 2026-11-22

- Added authenticated GET /opportunities with pagination.
- Returns open opportunities and selected display fields.
- Connected Explore opportunities to the backend.
- Fixed the DynamoDB reserved-word alias for capacity.
- Verified "Animal shelter support" appears for both NGO and volunteer accounts.

Editing, closing, and restricted-posting tests remain pending.
Backend remains local.

## NGO opportunity management — Malek Takieddine — 2026-11-22

- Added a paginated list of the signed-in NGO's opportunities.
- Added closing with backend checks for ownership, open status,
  and the expected updatedAt value.
- Closing preserves the database record.
- Verified Animal shelter support changed to closed in the NGO
  dashboard and disappeared from Explore opportunities.
- Added dashboard form styling and button spacing.
- Frontend production build and ESLint passed.

Cross-NGO ownership rejection tests and editing remain pending.
Backend remains local.

## Opportunity editing — Malek Takieddine — 2026-11-22

- Reused the posting form to edit existing open opportunities.
- Backend validates fields and dates.
- Updates require matching NGO ownership, open status, and updatedAt.
- Closed opportunities cannot be edited through this feature.
- Successfully tested editing as the owning NGO.
- Frontend production build and ESLint passed.

Cross-NGO rejection and concurrent-update tests remain pending.
Backend remains local; ECS deployment is not yet complete.



---

## NGO production deployment and verification — Malek Takieddine — 2026-11-23

This section supersedes earlier statements that the NGO backend is
local-only or that the NGO frontend integration is not deployed.

### Deployment

Account: NGO — 281780646139
Region: us-east-1

- Frontend: https://dkd4jyaiba9x9.cloudfront.net
- S3 bucket: vl-frontend-281780646139-us-east-1-an
- CloudFront distribution: E9RPPZQ6B75BA
- NGO API: https://ozb9ner0t1.execute-api.us-east-1.amazonaws.com
- HTTP API name: vl-ngo-http-api
- API ID: ozb9ner0t1
- Stage: $default, automatic deployment enabled.
- VPC link: vl-ngo-vpc-link (anshq0), verified Available.
- Internal Application Load Balancer: vl-ngo-api-alb
- Listener: HTTP 80.
- Target group: vl-ngo-api-tg, IP targets, HTTP 8000.
- Health check path: /health.
- ECS cluster: vl-ngo-cluster
- ECS service: vl-ngo-api-service
- Task definition: vl-ngo-api:1
- Launch type: Fargate, Linux x86_64.
- ECR image:
  281780646139.dkr.ecr.us-east-1.amazonaws.com/vl-ngo-api:v1
- CloudWatch log group: /ecs/vl-ngo-api
- Task role: vl-ngo-task-role
- Execution role: vl-ngo-execution-role

The browser connects to API Gateway over HTTPS.
API Gateway reaches the internal ALB through the VPC link.
The ALB forwards requests to ECS on port 8000.
The private backend connections currently use HTTP.

ECS tasks retain public IP assignment for outbound connectivity.
Removing this requires a separate outbound networking plan.

### Network configuration

VPC: vpc-08152b562c26d5ee3

Subnets:
- subnet-0884c3516533064a8 — us-east-1a
- subnet-00935c3f84f0bd048 — us-east-1b

Security groups:
- VPC link: sg-03c63b11806adb901
- ALB: sg-07af2bc0df878d0db
- ECS backend: sg-073c44034476dc9fc

ALB inbound HTTP 80 permits the VPC link security group.
Backend inbound TCP 8000 permits the ALB security group only.
Removed the temporary inbound rule permitting the developer's public IP.
Verified the hosted NGO dashboard still loads afterward.

### API routing and authentication

Routes attached to integration 9iv2txb:
- GET /{proxy+}
- POST /{proxy+}
- PATCH /{proxy+}

Replaced the catch-all $default/ANY routing after OPTIONS requests
reached FastAPI and returned 405.

Verified CORS preflight now returns HTTP 204.

API Gateway routes use AuthorizationType NONE.
Authentication and role authorization are enforced in FastAPI using
verified Cognito access tokens. This does not make protected endpoints public.

GET /health remains public.

### CORS

- Allowed origin: https://dkd4jyaiba9x9.cloudfront.net
- Allowed headers: authorization, content-type
- Allowed methods: GET, POST, PATCH, OPTIONS
- Maximum age: 300 seconds
- Allow credentials: false

### Frontend deployment commands

Run from frontend/ after signing in to AWS:

    aws sso login --profile vl-ngo

    VITE_NGO_API_URL=https://ozb9ner0t1.execute-api.us-east-1.amazonaws.com npm run build

    aws s3 sync dist/ s3://vl-frontend-281780646139-us-east-1-an/ --profile vl-ngo

    aws cloudfront create-invalidation --distribution-id E9RPPZQ6B75BA --paths "/*" --profile vl-ngo

The API URL is embedded at build time.
Changing it requires rebuilding and uploading the frontend.

### Verification on the hosted website

Passed:
- Public HTTPS /health returned status ok.
- Cognito login succeeded for NGO, admin, and volunteer test accounts.
- Explore loaded opportunity data.
- Approved NGO created an opportunity.
- Owning NGO edited the opportunity.
- Owning NGO closed the opportunity.
- Closed opportunities disappeared from Explore.
- Closed records remained visible in the owner's dashboard.
- New NGO registration was saved as pending.
- Pending NGO dashboard did not show the posting form.
- Admin approved the registration.
- Approved NGO dashboard unlocked the posting form.
- Admin rejected another test registration.
- Rejected NGO dashboard displayed the rejection and no posting form.
- A second NGO's own-opportunities list excluded the first NGO's records.
- Volunteer navigation excluded NGO/admin management.
- Direct frontend navigation to /#/ngo redirected the volunteer away.
- Unauthenticated GET /ngo/opportunities returned 401.
- Volunteer-token GET /ngo/opportunities returned 403:
  "The ngo role is required."
- Rejected-NGO-token GET /ngo/opportunities returned 403:
  "Your organization must be approved before posting."

The rejected-NGO result above tested GET access.
Direct rejected/pending NGO POST attempts have not yet been verified.

### Remaining tests and integration

- Direct cross-NGO edit/close rejection tests.
- Direct restricted POST tests for pending/rejected NGOs.
- Concurrent-update conflict tests.
- Registration editing/resubmission is not implemented.
- Coordinate volunteer self-signup, email verification, and safe role
  assignment with Ahmad.
- Connect Ahmad's applications API to the frontend placeholders.
- Connect Tarek's recommendation API to the frontend placeholder.
- Coordinate accepted-slot tracking and capacity updates with Ahmad.
- Coordinate embedding generation/refresh with Tarek.
- Reconcile deployed resources with the team's infrastructure ownership
  rules before changing any Terraform-managed resources.
- Remove the temporary Cognito USER_PASSWORD_AUTH test flow before
  the demo, in coordination with Ahmad.



  ## Additional deployed API tests — Malek — 2026-11-23

- Rejected NGO: direct POST /ngo/opportunities returned 403;
  approval is required even when bypassing the frontend.
- Second approved NGO: attempted edit of another NGO's open
  opportunity returned 409.
- Second approved NGO: attempted close of that opportunity
  returned 409.
- Original owner confirmed the opportunity remained open
  with its original title, then successfully edited it.
- Original owner: edit using the previous updatedAt value
  returned 409, verifying stale-update protection.

These results supersede the corresponding pending-test notes above.
Pending-NGO POST and simultaneous-request tests remain unverified.


---

## Volunteer backend on ECS — Ahmad Jaber — 2026-11-25

Moves the profile API (`GET/PUT /me/profile`) from the `vl-profile` Lambda to a
FastAPI container on ECS Fargate, behind the **same** API URL. Same pattern as
the NGO side (API Gateway → VPC link → internal ALB → Fargate).

Account: Volunteer — 170813308606. Region: us-east-1.
Built via console, except ECR, log group and execution role (CLI).

### Request path

```
browser ──HTTPS──▶ API Gateway 57bc1lggo1 (JWT authorizer, CORS, throttling)
        ──▶ VPC link o866vx [vl-volunteer-vpclink-sg]
        ──HTTP 80──▶ internal ALB vl-volunteer-api-alb [vl-volunteer-alb-sg]
        ──HTTP 8000──▶ Fargate task [vl-volunteer-ecs-sg]
        ──▶ DynamoDB vl-volunteers (task role)
```

The token is checked twice: by the API Gateway JWT authorizer and again in
FastAPI (`backend/volunteer/auth.py`, access tokens only).

### Resources

**Image**
- ECR repo `vl-volunteer-api` (tags IMMUTABLE, scan on push)
- Image `170813308606.dkr.ecr.us-east-1.amazonaws.com/vl-volunteer-api:v1`
  (index digest `sha256:b1bcfaa2…`, linux/amd64 image `sha256:a8dbb5d3…`, ~73 MB)
- Built from `backend/volunteer/Dockerfile`:
  `docker build --platform linux/amd64 -t vl-volunteer-api:dev .`
  Add `--provenance=false --sbom=false` for future tags so scan-on-push works.

**IAM**
- `vl-volunteer-execution-role`: trust `ecs-tasks.amazonaws.com`, policy
  `AmazonECSTaskExecutionRolePolicy` (pull from ECR, write logs).
- `vl-volunteer-task-role`: trust `ecs-tasks.amazonaws.com`, inline policy
  `vl-volunteers-profile-access` = `dynamodb:GetItem`, `dynamodb:UpdateItem` on
  `arn:aws:dynamodb:us-east-1:170813308606:table/vl-volunteers` only.

**Logs**
- `/ecs/vl-volunteer-api`, retention 14 days.

**Network** (default VPC `vpc-06bde51126cd27e68`, public subnets via IGW)
- Subnets: us-east-1a `subnet-0b82a17a7d1c55f19`, us-east-1b `subnet-0cfa9960130c445b3`
- `vl-volunteer-vpclink-sg` `sg-00720119e7304dcae`: no inbound
- `vl-volunteer-alb-sg` `sg-04addbdb3bf0b9107`: TCP 80 from vpclink SG only
- `vl-volunteer-ecs-sg` `sg-0c9723a3738487ebd`: TCP 8000 from ALB SG only
- Tasks get a public IP for **outbound only** (ECR, Cognito keys, DynamoDB,
  logs). No inbound rule allows the internet. No NAT gateway, no endpoints.

**Load balancer**
- ALB `vl-volunteer-api-alb`, **internal**, IPv4, both subnets, listener HTTP 80
  → `vl-volunteer-api-tg`. DNS (private only):
  `internal-vl-volunteer-api-alb-740373852.us-east-1.elb.amazonaws.com`
- Target group `vl-volunteer-api-tg`: IP targets, HTTP 8000, health check
  `GET /health` → 200 (default thresholds: 5 × 30 s to healthy).

**ECS**
- Cluster `vl-volunteer-cluster` (Fargate only, Container Insights off)
- Task definition `vl-volunteer-api:1`: 0.25 vCPU / 0.5 GB, Linux/x86_64,
  awsvpc, container `vl-volunteer-api` port 8000, env
  `COGNITO_USER_POOL_ID=us-east-1_is9qkiZoh`,
  `COGNITO_CLIENT_ID=6blnjutulha6k2gr0d1lf5fe9f`, awslogs → `/ecs/vl-volunteer-api`
  (prefix `ecs`). `VOLUNTEERS_TABLE` defaults to `vl-volunteers`.
- Service `vl-volunteer-api-service`: 1 task, both subnets, `vl-volunteer-ecs-sg`,
  public IP on, attached to `vl-volunteer-api-tg`, health check grace 60 s,
  circuit breaker with rollback.

**API Gateway** (`57bc1lggo1`, unchanged URL, JWT authorizer, CORS, throttling)
- VPC link (V2) `vl-volunteer-vpc-link` `o866vx`: both subnets, vpclink SG
- Integration `qlzy375`: private resource → ALB listener HTTP 80 via `o866vx`
- `GET /me/profile` and `PUT /me/profile` → `qlzy375`
- Old Lambda integration (`vl-profile`) deleted from the API. The `vl-profile`
  function, its role and log group are kept until after the demo as a rollback.

### Verification (25 Nov 2026)
- Local: `docker run -p 8001:8000 …` → `/health` 200, `/me/profile` 401.
- ECS: deployment COMPLETED, 1 running task, target `healthy`.
- Through the public URL with an **access token**:
  - no token → 401 (API Gateway)
  - `GET /me/profile` → existing 19 Nov profile from `vl-volunteers`
  - `PUT /me/profile` → `location` updated, `updatedAt` new, `createdAt`
    unchanged (19 Nov), `volunteerId` = Cognito `sub`
- `aws logs tail /ecs/vl-volunteer-api` shows `"GET /me/profile" 200` and
  `"PUT /me/profile" 200` from `172.31.x.x` (the ALB), so the container served them.

Repeat with `scripts/smoke-test.sh` or the PowerShell steps in slice 1 F
(they now request the **AccessToken**).

### Issues hit (and fixes)
- Docker Desktop crashing on Windows: C: drive full. Reinstalled with
  `--installation-dir` and `--wsl-default-data-root` on D:.
- `docker login` → "The stub received bad data": the ECR token is too long for
  Windows Credential Manager. Removed `credsStore` and renamed
  `docker-credential-wincred.exe` so the 12-hour token is stored in
  `~/.docker/config.json` instead.
- Execution role first created in the NGO account by mistake: deleted there,
  recreated in Volunteer with `--profile vl-vol`. Always check the account ID.
- Task role trusted `ecs.amazonaws.com` (wrong use case) so it didn't appear in
  the task definition: trust changed to `ecs-tasks.amazonaws.com`.
- Service first created with the default SG/all subnets/no load balancer, then
  recreated; later updated from the default SG to `vl-volunteer-ecs-sg`
  (rolling deployment, no downtime).
- ECR basic scan of v1: 9 HIGH / 5 MEDIUM, all in the base image's Debian
  `openssl`. Accepted for the demo (private behind an internal ALB, non-root);
  for production, add `apt-get upgrade` to the image and rescan.

### Cost (approx., us-east-1 list prices — check Billing)
| Item | Hourly | Per day | 30 days |
|---|---|---|---|
| ALB (fixed, plus tiny LCU usage) | ~$0.0225 | ~$0.54 | ~$16.20 |
| Fargate 0.25 vCPU + 0.5 GB | ~$0.0123 | ~$0.30 | ~$8.90 |
| Public IPv4 on the task | $0.005 | $0.12 | $3.60 |
| VPC link (HTTP API) | none | — | — |
| ECR storage (~73 MB), logs, DynamoDB, API requests | — | cents | < $0.50 |
| **Total, Volunteer side** | | **~$0.96** | **~$29** |

The NGO side has the same shape, so roughly double for the whole project.
That does **not** fit the original $5/month target if left running. Budget
alerts only warn; they don't stop spending.

### Stop / cleanup
- **Pause compute** (keeps everything): ECS service → Update → desired tasks **0**.
  Back to **1** to resume (~3 min to healthy). The ALB keeps billing.
- **After the presentations**, delete in this order:
  1. ECS service (scale to 0, then delete) and cluster; deregister task definitions
  2. API routes' integration `qlzy375` (or the whole API if retired), then VPC link `o866vx`
  3. ALB `vl-volunteer-api-alb`, then target group `vl-volunteer-api-tg`
  4. Security groups (ecs, alb, vpclink)
  5. ECR repo `vl-volunteer-api` (with images), log group `/ecs/vl-volunteer-api`
  6. IAM roles `vl-volunteer-task-role`, `vl-volunteer-execution-role`
  7. Retired Lambda: `vl-profile`, role `vl-profile-fn`, log group `/aws/lambda/vl-profile`
- Keep `vl-volunteers` until the team agrees the data is no longer needed.


---

## Applications API + cross-account calls — Ahmad Jaber — 2026-11-25

(Summary; contract in `docs/api-applications.md`.)

Account: Volunteer — 170813308606 (+ roles in NGO — 281780646139). Region: us-east-1.

- **Routes on API `57bc1lggo1`**
  - Browser, Cognito JWT (`cognito-jwt`), integration `qlzy375` (strips `x-vl-caller-arn`):
    `POST /applications`, `GET /me/applications`
  - Internal, **IAM auth only**, integration `x4f0r37` (overwrites `x-vl-caller-arn = $context.identity.userArn`):
    `GET /internal/opportunities/{opportunityId}/applications`,
    `POST /internal/applications/{applicationId}/decision`
- **Tables (Volunteer):** `vl-applications` (PK `applicationId` = `<opportunityId>_<volunteerId>`,
  GSIs `byVolunteer`, `byOpportunity`, stream NEW_AND_OLD_IMAGES), `vl-opportunity-slots` (`acceptedCount`).
- **Cross-account roles (STS AssumeRole + SigV4, no stored keys):**
  - NGO `vl-ngo-internal-api-caller` ← trusted by `vl-volunteer-task-role`, session `vl-volunteer-api`.
    Inline policies: `invoke-internal-get-opportunity`, and (26 Nov) `vl-volunteer-email-lookup`
    = `cognito-idp:ListUsers` on pool `us-east-1_is9qkiZoh` only.
  - Volunteer `vl-volunteer-internal-api-caller` ← trusted by `vl-ngo-task-role`, session `vl-ngo-api`.
- **NGO API `ozb9ner0t1`:** `GET /internal/opportunities/{opportunityId}` and `/internal/{proxy+}` are IAM-only,
  header stamped the same way; browser integration strips it.
- **Code:** `backend/volunteer/applications.py`, `ngo_client.py`, `internal.py`; NGO side
  `backend/ngo/applications.py`, `volunteer_client.py`. Accept = one DynamoDB transaction
  (status pending→accepted + `acceptedCount < capacity`).
- **Verified 25 Nov:** unsigned internal calls → 403; no token → 401; SSO admin can't assume either caller role;
  admin-signed call refused by the caller-ARN check.

---

## Application workflow (step 4) — Ahmad Jaber — 2026-11-26

Event-driven workflow for every application: notify the NGO, wait for the decision
(48 h, one reminder, then expire), notify the volunteer, remind them the day before
the event. Built from CloudShell with `scripts/step4-setup.sh` (re-runnable);
definitions and IAM policies in `infra/workflow/`.

Account: Volunteer — 170813308606. Region: us-east-1.

### Flow

```
POST /applications ──▶ vl-applications (PutItem, the ONLY write)
   stream ──▶ Pipe vl-applications-pipe  (filters: INSERT status=pending
             │                            | MODIFY pending→accepted/rejected)
             ▼
        bus vl-applications-bus
          ├─ rule vl-application-created ──▶ Standard SFN vl-application-workflow
          └─ rule vl-application-decided ──▶ Express SFN vl-decision-relay ─ SendTaskSuccess(token)

vl-application-workflow:
 Config(48h) → Claim (set workflowExecution IF not set; else Duplicate → stop)
 → NotifyNgoAndWait (SQS .waitForTaskToken, timeout 48h)
      email worker parks the token on the row (IF status=pending), emails the NGO
   ├ decision (relay returns token) → NotifyVolunteer
   └ timeout → CheckStatus: decided? → NotifyVolunteer
                            pending  → RemindNgoAndWait (NEW token, 48h)
                                          └ timeout → CheckStatus → Expire (status=expired IF pending)
                                                                   → email volunteer "expired"
 accepted → reminderAt = startAt − 24h → Wait → event reminder email
```

Email jobs: `vl-email-queue` → `vl-email-worker` (Lambda) → SES. After 3 failed
receives a job moves to `vl-email-dlq`. Pipe/rule delivery failures go to `vl-events-dlq`.

### Design decisions (Q&A)
- **No dual write:** the backend only writes the row; events come from the table stream.
  The decision route is unchanged: its status update *is* the decision event.
- **Duplicates are harmless:** Pipes/EventBridge can't set an execution name, so identity
  is the `applicationId` via the conditional `Claim` write. A 2nd execution ends in `Duplicate`.
- **Expired tokens are never reused:** a timeout goes to `CheckStatus` (reads the real status);
  a reminder uses a fresh token which the worker overwrites on the row. A stale token in the
  relay → `TaskTimedOut` → ignored.
- **Races:** decided before the token is parked → the worker's conditional write fails and the
  worker returns the token itself. Decided at the last second before expiry → `Expire` condition
  fails → workflow continues with the stored decision.
- **Tokens stay server-side:** on the row only; API responses use a field whitelist.
- **Only Lambda = email worker** (small add-on). The relay is a 1-step Express workflow (SDK call).
- **Volunteer email:** looked up in Cognito by the token's `sub` at apply time (cross-account,
  `ListUsers` only), stored as `volunteerEmail`. Never from the browser. Lookup failure doesn't block applying.

### Resources

| Resource | Name / details |
|---|---|
| SQS | `vl-email-queue` (visibility 60 s, retention 4 d, SSE-SQS, redrive → `vl-email-dlq` after 3), `vl-email-dlq` (14 d), `vl-events-dlq` (14 d, policy: only rules on `vl-applications-bus`) |
| SES (sandbox) | identities `ahmadj3100+vl-noreply@gmail.com` (sender), `ahmadj3100+ngo@gmail.com`, `ahmadj3100@gmail.com`, `malektakieddine11@gmail.com` — all Verified |
| Lambda | `vl-email-worker`, Python 3.13 arm64, handler `handler.handler`, 10 s, env `APPLICATIONS_TABLE`, `SENDER_EMAIL`; SQS trigger batch 5, ReportBatchItemFailures, max concurrency 2; role `vl-email-worker-role-g5tnmi0k` (+ `AWSLambdaSQSQueueExecutionRole`, inline `vl-email-worker-access`) |
| EventBridge | bus `vl-applications-bus`; rules `vl-application-created` (INSERT → workflow, input transformer `{applicationId, opportunityStartAt}`), `vl-application-decided` (MODIFY → relay, input = NewImage); retries 10 / 1 h, DLQ `vl-events-dlq`; role `vl-applications-events-role` (StartExecution on both) |
| Pipe | `vl-applications-pipe`: `vl-applications` stream (LATEST, batch 1, 3 retries, DLQ `vl-events-dlq`) → bus; role `vl-applications-pipe-role` |
| Step Functions | `vl-application-workflow` (STANDARD, role `vl-application-workflow-role`: GetItem/UpdateItem on `vl-applications`, SendMessage on `vl-email-queue`); `vl-decision-relay` (EXPRESS, role `vl-decision-relay-role`: SendTaskSuccess). Logs ERROR → `/aws/vendedlogs/states/<name>` (14 d) |
| Logs | `/aws/lambda/vl-email-worker` 14 d |
| Volunteer backend | image `vl-volunteer-api:v2-email`, task def `vl-volunteer-api:3` (rev 2 = rollback), built + deployed from CloudShell |

### Verification (26 Nov 2026, `scripts/step4-e2e-test.sh`)
- `start`: pending row inserted → pipe RUNNING → execution started → `workflowExecution` set,
  token parked; worker log `sent ngo_new_applicant`; NGO email received.
- `dup`: second execution for the same application → `Duplicate` → succeeded, nothing sent.
- `decide accepted`: relay returned the token → `NotifyVolunteer` → `WasAccepted` →
  `ComputeReminderTime` → `WaitUntilReminder`; worker log `sent decision`; email received.
- `vl-email-dlq` = 0. Test execution stopped, test row deleted.
- Volunteer backend v2-email: deployment stable, `/me/profile` without token → 401.
- **Not yet shown:** the timeout path (set `Config` to 120 s for the demo), full UI run.

### Demo: show the reminder/expiry path
Step Functions → `vl-application-workflow` → Edit → state `Config` → `decisionTimeoutSeconds` 120 → Save.
Apply, don't decide: ~2 min reminder email, ~4 min `expired` + volunteer email.
**Set it back to 172800 afterwards.**

### Cost (approx., list prices)
Nothing here bills while idle. Per application roughly 15 Standard state transitions
($0.025/1,000), a few events/pipe requests/SQS messages ($0.40–1/million), 2–4 Lambda
invocations and SES emails ($0.10/1,000). The whole demo costs well under $0.10.
Waiting (48 h, until the event) is free in Standard workflows.

### Stop / cleanup (after the presentations)
1. Stop running executions of `vl-application-workflow`.
2. Pipe `vl-applications-pipe` → Stop, then delete.
3. Rules `vl-application-created`/`-decided` (remove targets first), bus `vl-applications-bus`.
4. State machines `vl-application-workflow`, `vl-decision-relay`; their log groups.
5. Lambda `vl-email-worker` (trigger first), its role and log group.
6. Queues `vl-email-queue`, `vl-email-dlq`, `vl-events-dlq`.
7. IAM roles `vl-applications-pipe-role`, `vl-application-workflow-role`, `vl-decision-relay-role`,
   `vl-applications-events-role`; NGO inline policy `vl-volunteer-email-lookup`.
8. SES identities (optional, free).

---

## Volunteer profile page — Ahmad Jaber — 2026-11-26

`frontend/src/pages/ahmad/Profile.jsx` (branch `malek-ahmad-integration`), route `/#/profile`,
"My profile" in the volunteer nav. Create/edit via `GET`/`PUT /me/profile` (already live).
Limits mirror `profiles.py`; the backend still validates. Apply errors about a missing profile
link to the page. Lint + build pass; browser test pending (local `npm run dev`).


## Hosted frontend deployment and verification — Malek — 2026-11-27

- Deployed the production frontend to S3 and CloudFront:
  https://dkd4jyaiba9x9.cloudfront.net
- Built with the deployed NGO and Volunteer API URLs.
- Added the CloudFront origin to the Volunteer API Gateway CORS configuration.
- Verified hosted volunteer profile and application history.
- Verified hosted NGO applicant review and acceptance.
- Verified acceptance and rejection emails during integration testing.
- Verified capacity protection with a capacity-1 opportunity:
  two volunteers applied, one was accepted, and accepting the
  second from an outdated browser tab was refused.
- Confirmed the full opportunity displays 1 / 1 and disables Accept.
- Reminder, expiry, and event-reminder verification remains with Ahmad.
  (All three since verified live; see "Workflow paths verified live" below.)

---

## AI matching (Titan embeddings) — Tarek Kaadan — 2026-11-27

Account: Volunteer — 170813308606. Region: us-east-1.
Deployed by Ahmad (v3); verified by Tarek, 27 Nov 2026. Design and contracts: `docs/matching.md`.

Matching runs inside the Volunteer ECS container (`backend/volunteer/matching/`), not a
Lambda, and uses no OpenSearch. Ahmad's applicants code calls `rank_volunteers()` in-process.
The Volunteer backend never reads NGO tables: it keeps its own copy, `vl-opportunity-index`,
filled by the NGO backend through `PUT /internal/opportunities/{id}` (option a: STS + SigV4).

### Resources
- **Bedrock:** `amazon.titan-embed-text-v2:0`, on-demand, 512 dims, `normalize: true`.
  SCP `OnlyTitanEmbeddingModels` allows only `amazon.titan-embed-*`.
- **DynamoDB** (on-demand, AWS-owned key):
  - `vl-opportunity-index`: PK `opportunityId` (S)
  - `vl-volunteer-embeddings`: PK `volunteerId` (S)
- **Task role** `vl-volunteer-task-role`, inline policy `vl-matching-access`:
  - `bedrock:InvokeModel` on the Titan v2 ARN only
  - `GetItem`/`BatchGetItem` on `vl-volunteers`
  - `GetItem`/`BatchGetItem`/`PutItem` on `vl-volunteer-embeddings`
  - `GetItem`/`PutItem`/`UpdateItem`/`Scan` on `vl-opportunity-index`
- **ECS:** task definition `vl-volunteer-api:5`, image `vl-volunteer-api:v3`. Env:
  - `BEDROCK_MODEL_ID=amazon.titan-embed-text-v2:0`
  - `EMBED_DIMENSIONS=512`
  - `OPPORTUNITY_INDEX_TABLE=vl-opportunity-index`
  - `VOLUNTEER_EMBEDDINGS_TABLE=vl-volunteer-embeddings`
  - `NGO_BACKEND_CALLER_ARN` (unchanged)
  - Rollback: `vl-volunteer-api:4`.
- **API `57bc1lggo1`:**
  - `GET /me/recommendations`: JWT `cognito-jwt` (`vp1hbm`) → `qlzy375` (strips `x-vl-caller-arn`)
  - `PUT /internal/opportunities/{opportunityId}`: AWS_IAM → `x4f0r37` (overwrites
    `x-vl-caller-arn` with `$context.identity.userArn`)
  - `vl-volunteer-internal-api-caller` policy `invoke-internal-application-routes` includes
    `57bc1lggo1/*/PUT/internal/opportunities/*`

### Verification (27 Nov 2026)
- **Local:** `cd backend/volunteer && python -m pytest` → 185 passed.
- **Titan from the account:** model ACTIVE / AUTHORIZED. A test `invoke-model` returned 512
  numbers with length 1.0.
- **Deployed config checked (read-only):**
  - service on `:5`, rollout COMPLETED, 1/1 running
  - env vars present
  - both tables ACTIVE
  - policy, routes, authorizer, header mappings and caller-role invoke match the spec
- **Live HTTP:**
  - `GET /me/recommendations` with no token → 401; with a garbage token → 401 (API Gateway)
  - unsigned `PUT /internal/opportunities/x` → 403 (API Gateway)
  - `PUT` SigV4-signed by an SSO admin → 403 `{"detail":"Forbidden."}` from the container.
    The log shows `internal route refused: caller '…AWSReservedSSO_AdministratorAccess…'`, and
    nothing was written to `vl-opportunity-index`.
- **Logs:** `/ecs/vl-volunteer-api` since the v3 start shows no `matching:` errors or tracebacks.

### Verification with the NGO sync live (28 Nov 2026)
Malek deployed the NGO sync as `vl-ngo-api:3`. The first resync scanned 6 rows, synced 6 and
failed 0. Create, edit and close then synced on their own, and a closed opportunity dropped out
of recommendations. The Recommendations page at `/#/recommendations` shows ranked results.

Checked read-only from the Volunteer account:
- **`vl-opportunity-index`:** 7 rows (the 6 from the resync, plus one created afterwards that
  synced on its own).
  - Each row's `opportunityId`, `status` and `updatedAt` match `vl-opportunities` in the NGO
    account exactly (3 open, 4 closed).
  - Every row has a vector: `amazon.titan-embed-text-v2:0`, 512 dimensions, length 1.0000,
    plus `sourceTextHash` and `embeddedAt`.
  - An edited row (`7fa948a7…`) was re-embedded at the time of its edit; `9375ab70…` was
    closed and kept its vector, because its text didn't change.
- **`vl-volunteer-embeddings`:** 1 row, from the lazy embed on a volunteer's first
  `GET /me/recommendations` (512 dimensions, length 1.0000). This shows the volunteer-token path
  returned results.
- **Logs:** `/ecs/vl-volunteer-api`, last 3 h: no `ERROR`, `Traceback`, `unavailable` or
  `refused` lines.
- **Not checked by me:** an NGO-token `GET /me/recommendations` → 403. The tests cover this
  (`require_volunteer`).

### Cleanup (after the presentations)
1. Remove both routes, and remove `…/PUT/internal/opportunities/*` from the caller role's policy.
2. Delete inline policy `vl-matching-access` from `vl-volunteer-task-role`.
3. Delete tables `vl-opportunity-index` and `vl-volunteer-embeddings`. Both can be rebuilt
   (resync and lazy embedding).
4. Bedrock is pay-per-call: nothing to delete. Rolling back to `:4` alone also disables matching.

---

## NGO matching sync integration — Malek — 2026-11-28

- Branch: malek-ahmad-FINAL-integration-copy.
- Integration commit: a6fcf9e.
- NGO backend deployed as vl-ngo-api:3 using image vl-ngo-api:v3-matching-sync.
- Create, edit, and close queue background sync of the saved row through the existing STS/SigV4 Volunteer API client.
- Sync sends only the nine fields required by the matching contract.
- Failed syncs receive three retries, then log the failure.
- Background tasks are best-effort; admin resync repairs missed updates.
- Added admin-only POST /admin/opportunities/resync with full scan pagination and success/failure counts.
- Initial live resync: 6 scanned, 6 synced, 0 failed.
- Integrated Recommendations.jsx and deployed the production frontend to S3/CloudFront.
- Verified ranked recommendations on the hosted website.
- Verified automatic create/edit sync without manual resync.
- Verified closing Capacity limit test removed it from recommendations.
- Validation: NGO 54 tests passed; Volunteer 185 tests passed; frontend lint and production build passed.
- Index rows and stored AI vectors confirmed by Tarek on 28 Nov (see "AI matching" above).

---

## Availability rule deploy and frontend redeploy — Tarek Kaadan — 2026-12-01

Account: Volunteer — 170813308606. Region: us-east-1. Code: `main` after PR #6.

### What changed
- **Availability rule** (`backend/volunteer/matching/`):
  - Each opportunity's start time, converted to Beirut time, becomes an `Availability` line in its embedding text: `weekdays` or `weekends`, plus `evenings` from 17:00.
  - When that slot is outside what the volunteer chose, the score is multiplied by `AVAILABILITY_MISMATCH = 0.85`. `emergency` is ignored.
  - This applies to both `GET /me/recommendations` and applicant ranking.
- **Applicant ranking** (Ahmad, 602e84a) was already live as `vl-volunteer-api:v4-ranking` (task definition `:6`, 30 Nov). It is unchanged in this deploy.

### Volunteer backend
- Image `vl-volunteer-api:v5-availability`, built locally from `backend/volunteer`:
  `docker build --platform linux/amd64 --provenance=false`.
- ECR push: `docker login` failed again with "The stub received bad data". I used a temporary `DOCKER_CONFIG` whose `config.json` held the ECR auth directly, and deleted it after the push.
- Task definition `vl-volunteer-api:7`: a copy of `:6` with only the image changed (same env, roles and size).
- Service `vl-volunteer-api-service` on `:7`: rollout COMPLETED, 1/1 running.
- **Rollback:** `vl-volunteer-api:6`.

### Frontend
- Built with `VITE_NGO_API_URL` and `VITE_VOLUNTEER_API_URL`.
- Synced to `vl-frontend-281780646139-us-east-1-an`: `assets/` immutable, `index.html` no-cache.
- CloudFront `E9RPPZQ6B75BA` invalidation `/*` completed.
- Live bundle: `index-BGjmCxok.js`. It includes the NGO dashboard Applications / Pending review / Places filled stats and the Best-matched applicants card.

### Verification (1 Dec 2026)
- No token: `/me/profile` → 401, `/me/recommendations` → 401.
- Logs: real requests return 200 with no errors.
- Signed-in volunteer (availability `weekends`), `GET /me/recommendations`. I recomputed each score from the stored vectors in `vl-volunteer-embeddings` and `vl-opportunity-index`:

  | Opportunity | Start (Beirut) | Fits | Raw cosine | Expected | API |
  |---|---|---|---|---|---|
  | First aid matching test updated | Thu 22:15 | no | 0.7289 | ×0.85 = 0.6196 | 0.6196 |
  | Application flow test | Sat 13:22 | yes | 0.2907 | 0.2907 | 0.2907 |

- Both opportunity vectors' `sourceTextHash` matches the new text, which includes the Availability line.
- Tests: Volunteer 213 passed, NGO 54 passed, frontend lint and build OK.
- Not checked live: the NGO dashboard with an NGO account.

---

## Skills blended into the match score — Tarek Kaadan — 2026-12-01

Account: Volunteer (170813308606). Region: us-east-1. Details: `docs/matching.md`, "Skills blended into the score".

**Why:** a volunteer with 1 of 5 required skills was shown 58% ("Good match").

**Change:** score = similarity × (0.5 + 0.5 × share of required skills) × 0.85 when availability misfits.

**Deploy:**
- Image `vl-volunteer-api:v6-skills`.
- Task definition `vl-volunteer-api:8`, a copy of `:7` with only the image changed.
- Rollout COMPLETED, 1/1 running.
- **Rollback:** `vl-volunteer-api:7`.

**Verified live:** "test" (1 of 5 skills, Friday start) went from 0.5782 to 0.3469. That equals 0.6802 × 0.6 × 0.85 and is shown as 35%, Low match.

**Tests:** Volunteer 223 passed, NGO 54 passed.

## Soft skill credit, coverage curve and location factor — Tarek Kaadan — 2026-12-01

Account: Volunteer (170813308606). Region: us-east-1. Details: `docs/matching.md` and `docs/AI_HANDOFF.md` §4.

**Why:** synonyms got no credit, and a volunteer with 1 of 3 skills showed as Low. On the evaluation set (`scripts/matching_eval.py`), 5 right matches were shown Low.

**Change:** a skill the volunteer doesn't list exactly gets partial credit from its cosine to the whole profile (0.22 → 0, 0.40 → full); coverage = 1 − (1 − share)²; × 0.9 when both locations are given and neither contains the other. Skill vectors are stored on `vl-opportunity-index` rows as `skillEmbeddings` at sync time. No IAM change: the task role already had UpdateItem on the index table and Titan access.

**Deploy:**
- Image `vl-volunteer-api:v7-soft-skills`.
- Task definition `vl-volunteer-api:9`, a copy of `:8` with only the image changed (checked by diffing the two).
- Rollout COMPLETED at 02:45 Beirut time, 1/1 running.
- **Rollback:** `vl-volunteer-api:8`.

**Verified live:**
- `/me/profile` and `/me/recommendations` without a token return 401.
- The new task served `GET /me/recommendations` with 200 from 02:48 to 02:54; no 5xx or tracebacks in the logs.
- `skillEmbeddings` is filled on both upcoming open opportunities ("test": 5 of 5 skills, "First aid station": 3 of 3).
- Evaluation against live Titan: NDCG@3 0.959, best match first 12 of 12, right matches 61% on average, irrelevant 16%, right matches shown Low 1 (was 5).

**Known quirk:** "test" lists made-up skills ("sskkd", "sodk"). Against the junk test profile they get about 0.46 credit, so its live score (0.4618) is inflated. Real profiles are not affected the same way, but gibberish skills are not filtered.

**Tests:** Volunteer 230 passed, NGO 54 passed.

## Workflow paths verified live: NGO reminder, expiry, event reminder — Tarek Kaadan — 2026-12-01

Account: Volunteer (170813308606). Region: us-east-1. Times are UTC.

**Timings: not shortened.** `Config.decisionTimeoutSeconds` stayed at 172800 (48 h) throughout; the live
definition was compared with `infra/workflow/application-workflow.asl.json` and matches. The setting is
shared by every new application, so shortening it would also have hit real applications. The reminder and
expiry run below used the real 48 h timers. The event-reminder test used the real rule (start − 24 h) with
an event starting 24 h 8 min after the test began, so nothing needed restoring.

### 1–2. NGO reminder, then expiry with volunteer email (real application, real timers)

- Execution `1b6c7bd9-db8c-54b9-0511-5897bd2d3fa7_248742f7-eed4-2afd-8a23-fae63960dff0`
  for application `9375ab70-f0c5-4598-84c5-7ebc2c554483_c4d81438-…` ("Capacity limit test", never decided).

| Time (UTC) | State | Email worker log |
|---|---|---|
| 2026-11-26 23:23:28 | `Claim` → `NotifyNgoAndWait` | 23:23:29.042 `sent ngo_new_applicant` |
| 2026-11-28 23:23:28 | `CheckAfterFirstWait` → `StillPendingAfterFirstWait` → `RemindNgoAndWait` | 23:23:32.096 `sent ngo_reminder` (to the NGO contact) |
| 2026-11-30 23:23:28 | `CheckAfterSecondWait` → `StillPendingAfterSecondWait` → `Expire` → `NotifyExpired` | 23:23:32.396 `sent expired` (to the volunteer) |

- Execution SUCCEEDED, stopped 2026-11-30 23:23:29.
- Final row: `status = expired`, `expiredAt = 2026-11-30T23:23:28.739Z`.
- Delivery: the worker logs `sent` only after SES `SendEmail` succeeds. SES send statistics show delivery
  attempts in the 2026-11-28 23:19 and 2026-11-30 23:19 buckets with 0 bounces, rejects and complaints.

### 3. Accepted volunteer's event reminder (test application, SES mailbox simulator)

- **Method:** a row was inserted straight into `vl-applications`, the same fields the API writes, with
  `status = pending` and ids `wftest-1796087870_wfvol-1796087870` (they match no real NGO or volunteer list).
  `opportunityStartAt = 2026-12-02T01:25:50Z`. Both email addresses were `success@simulator.amazonses.com`,
  so no person was emailed. Acceptance was made by updating the row (`pending → accepted`), the same
  stream change the API's decision makes. The API's apply and decide steps themselves were verified
  earlier (see "Application workflow").
- Script: `wf_event_reminder.py` (session scratchpad, not committed). Everything after the insert is the
  live chain: stream → pipe → bus → Step Functions → SQS → `vl-email-worker` → SES, and the relay.
- Execution `9672da6b-8332-6fca-0161-0b196177099f_003329cf-be7a-096d-37fe-1529a8caf430`.

| Time (UTC) | Step | Email worker log |
|---|---|---|
| 01:17:52 | row inserted (pending) | |
| 01:17:54.9 | `Config` → `Claim` → `NotifyNgoAndWait` | 01:17:58.605 `sent ngo_new_applicant` |
| 01:17:59 | row updated to accepted; relay returned the token | |
| 01:18:00.2 | `NotifyVolunteer` → `WasAccepted` → `ComputeReminderTime` → `ReminderStillAhead` → `WaitUntilReminder` | 01:18:00.541 `sent decision` |
| 01:25:50.4 | `EventReminder` (exactly start − 24 h) → `Done` | 01:25:53.687 `sent event_reminder` |

- Execution SUCCEEDED at 01:25:50. Final row status `accepted`. `vl-email-dlq` = 0, `vl-events-dlq` = 0.
- Cleanup: the test row was deleted (stream REMOVE events are not matched by the pipe filter).
- Three real accepted applications are still waiting for their reminders: 2026-12-04 07:00,
  2026-12-14 23:19 and 2026-12-25 11:22.

**Result: all five email types verified on live AWS:** `ngo_new_applicant`, `ngo_reminder`, `decision`,
`expired`, `event_reminder`.

## Recommendations API performance test — Tarek Kaadan — 2026-12-01

Account: Volunteer (170813308606). Endpoint `GET /me/recommendations?limit=10`. Raw results:
`perf-results.json` and `perf-embed.json`; scripts `perf.py` and `bench_scale.py` (session scratchpad, not committed).

**Setup**
- Backend: `vl-volunteer-api:9` (`v7-soft-skills`), 1 Fargate task, 0.25 vCPU, 512 MB, x86_64.
- API Gateway stage throttle: 10 rps steady, burst 20, shared by all users on the stage.
- Index: 9 rows in `vl-opportunity-index`, 3 open, **2 recommendable** (open and not started). Each request
  scans 9 rows and scores 2. All opportunity and skill vectors were already stored.
- User: a temporary volunteer, `vl-perftest-…@example.com`, created with `AdminCreateUser` (no email sent),
  with a realistic profile (paramedic, Beirut, 3 skills). The user, the profile row and the embedding row
  were deleted afterwards; `list-users` returns 0 matches.
- Client: one Windows PC in Lebanon calling us-east-1 over kept-alive HTTPS (httpx, thread pool).
  All times below are client-side and include about 150 ms of network round trip.

**Results (client-side, ms)**

| Phase | Requests | Concurrency | 200 | 429 | 5xx / errors | p50 | p95 | p99 | max | Offered rps |
|---|---|---|---|---|---|---|---|---|---|---|
| Network floor (401 at authorizer, no backend) | 40 | 1 | – | – | 0 | 149 | 233 | – | 250 | – |
| Cached vectors | 60 | 1 | 60 | 0 | 0 | 204 | 275 | 318 | 336 | 4.7 |
| Cached vectors | 100 | 5 | 96 | 4 | 0 | 185 | 293 | 641 | 717 | 23.5 |
| Cached vectors | 100 | 10 | 85 | 15 | 0 | 299 | 649 | 841 | 1021 | 30.4 |
| Generates an embedding (profile changed before each GET) | 30 | 1 | 30 | 0 | 0 | 381 | 459 | 499 | 506 | 1.7 |

- **Embedding requests:** each GET followed a saved profile change, so it made exactly one Titan call.
  CloudWatch shows 31 `Invocations` for the run (30 plus the first call), with 0 client errors, server
  errors and throttles. Titan's own latency was p50 133 ms and p95 151 ms. An embedding adds about
  180 ms at p95 over the cached path.
  - An earlier 20-request run was discarded: one profile PUT was throttled (429) and not checked, so
    only 19 of its GETs embedded. The re-run retries throttled PUTs.
- **First request for a new profile:** 492 ms and 674 ms (two runs). **Profile PUT:** p50 168 ms.
- **Server side (API Gateway metrics, first run window):** `IntegrationLatency` p50 22 ms, p95 304 ms,
  p99 571 ms. 5xx = 0. Peak ECS CPU 33.6% (1-minute max); memory 16.6%.
- **Failures:** none from the backend (0 5xx, 0 network errors, every 200 was `ranked: true`). All 19
  failed requests were 429s from API Gateway throttling, above about 10 rps once the burst of 20 was used up.

**Scaling beyond the live data (offline benchmark, not live).** This runs the real `service.recommend()`
code with the test suite's in-memory store, random 512-d vectors, 3 skills per opportunity and every
vector pre-stored. It measures ranking CPU only, single-threaded, on an AMD desktop CPU (16 threads):

| Open opportunities | 10 | 100 | 500 | 1,000 | 2,000 | 5,000 |
|---|---|---|---|---|---|---|
| p50 ms | 6.5 | 55 | 272 | 527 | 1,053 | 2,645 |
| p95 ms | 9.5 | 65 | 318 | 621 | 1,114 | 2,701 |

- About 0.53 ms per open opportunity, linear, with 0 Titan calls. A 0.25 vCPU Fargate task will be
  slower; that was not measured.
- DynamoDB is not included. A live row is about 2.6 KB plus 2 KB per required skill (512 float32 values
  per vector), so a 3-skill row is about 9 KB. The `Scan` reads closed rows too, because the filter
  applies after the read. 1,000 rows is therefore about 9 MB, or at least 9 sequential 1 MB pages per request.

**Conclusions for the scalability analysis**
1. At today's size (2 recommendable opportunities), the backend takes about 22 ms at the median. What
   users see is mostly network distance to us-east-1.
2. The first limit reached is the API Gateway throttle (10 rps, burst 20, stage-wide), not the backend:
   CPU peaked at 34% at about 30 rps offered. Raising throughput means raising the stage throttle first,
   then adding tasks.
3. Embeddings cost one Titan call (about 130–150 ms) only when a profile changes. Opportunity and skill
   vectors are made at NGO sync time, so page loads normally don't call Titan.
4. The linear scan becomes the bottleneck at a few hundred open opportunities: about 0.5 s of CPU per
   request at 1,000 on a fast desktop, more on 0.25 vCPU, plus multi-page scans. Next steps would be a
   status-keyed query (a GSI on `status`) instead of `Scan`, then a precomputed top-N per volunteer or a
   vector index.

**Not tested:** many users embedding at once (Bedrock quotas), more than one task or autoscaling,
sustained load, and a client close to us-east-1.

## Full feature test through the live APIs — Tarek Kaadan — 2026-12-01

Script `e2e.py` (session scratchpad, not committed): 61 checks across all three roles, run against
the live NGO and Volunteer APIs. **Result: 61/61 passed** (run 2, 01:40 UTC).

- **Users:** five temporary users made through the real `SignUp` + `AdminConfirmSignUp`, so the
  post-confirmation trigger assigned the groups. The admin group was added by hand to one of them,
  because sign-up can never create an admin. Emails were marked verified, as a real user's code
  entry does. Every address was `success+…@simulator.amazonses.com`, so no person was emailed.
- **Covered:**
  - **Sign-up:** volunteer and ngo groups assigned; a sign-up claiming "admin" gets no group and is refused admin routes.
  - **NGO:** registration (pending, duplicate 409); a pending or rejected NGO cannot post; admin lists,
    approves and rejects NGOs; post (a past start gets 422), list, edit, a stale edit gets 409, another
    NGO's edit gets 403; close.
  - **Volunteer:** Explore lists the new post; recommendations without a profile come back unranked,
    not as an error; profile validation (unknown field 400); profile save and read.
  - **Recommendations:** the post appeared after the NGO sync, the medic scored 0.6308 and the teacher
    0.1821; the closed post left recommendations.
  - **Applications:** apply without a profile 409, apply 201, duplicate 409, unknown field 400, an NGO
    cannot apply, internal fields hidden.
  - **NGO review:** applicants ranked best match first; another NGO is refused (403); accept; capacity 1
    refuses the second accept (409); reject; re-deciding 409.
  - **Statuses and admin tools:** the volunteer sees accepted or rejected; applying to a closed post
    gets 409; admin resync works and an NGO cannot resync.
- **Workflow:** for each application, worker logs `sent ngo_new_applicant` and `sent decision`. The
  rejected run SUCCEEDED; the accepted run reached `WaitUntilReminder` and was then stopped (cleanup).
  DLQs 0.
- **Run 1 (60/61):** the decision emails were skipped with "no recipient". That run's users were
  confirmed by admin, so `email_verified` stayed false, and `ngo_client.get_volunteer_email` correctly
  returns only verified emails. This is expected behaviour, not a bug.
- **Cleanup (checked):** 0 test users, NGOs, opportunities (NGO table and index), applications or
  profiles left.
- **Not covered here:** the browser UI itself (no browser in this session), password reset, and email
  verification codes.

---

## Soft skill credit, coverage curve and location — Tarek Kaadan — 2026-12-01

Account: Volunteer (170813308606). Region: us-east-1. Details and evaluation: `docs/matching.md`, "Soft skill credit, coverage curve and location".

**Change:**
- Unlisted required skills get partial credit from their similarity to the volunteer's profile.
- Coverage is `1 - (1 - share)^2`.
- ×0.9 when the locations differ.
- Skill vectors are stored on index rows as `skillEmbeddings`.

**Evaluation** (`scripts/matching_eval.py`, 12 volunteers × 16 opportunities, live Titan):
- Right matches shown "Low": 5 → 1.
- Mean score of right matches: 56% → 61%.
- Irrelevant: 14% → 16%, none at 55% or more.
- Best match first for 12 of 12.

**Deploy:**
- Image `vl-volunteer-api:v7-soft-skills`.
- Task definition `vl-volunteer-api:9`, a copy of `:8` with only the image changed.
- Rollout COMPLETED, 1/1 running.
- No IAM change: the task role already allowed `UpdateItem` on `vl-opportunity-index` and Titan.
- **Rollback:** `vl-volunteer-api:8`.

**First request after deploy:** skill vectors are made lazily (up to 10 per request) for opportunities synced before v7. NGO edits made after v7 make them at sync time.

**Expected live value:** "test" (abf161f6) for the test volunteer should be 0.6802 × 0.6789 = 0.4618 (46%, Fair), up from 0.3469.
- Part of the rise is junk test data: the nonsense skill "sskkd" gets 0.46 credit against a profile containing "12213123".
- Real profiles behaved as in the evaluation.

**Tests:** Volunteer 230 passed.
