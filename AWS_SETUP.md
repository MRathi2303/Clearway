# Clearway AWS Setup Guide

Region: `ap-south-1` (Mumbai)
IaC template: `template.yaml` (AWS SAM)

Any teammate or coding agent can provision the full Clearway backend with `template.yaml`, or create each resource manually using the exact names and settings below. Do not commit `.env` or API keys to Git.

## 1. Teammate IAM User and Permissions (Create First)

Create one IAM user for deployment (example: `clearway-deployer`) with MFA enabled and CLI access keys (`aws configure`).

Attach these permissions scoped to `ap-south-1`:
- CloudFormation & SAM artifacts: `AWSCloudFormationFullAccess`, `AmazonS3FullAccess`
- IAM role creation for SAM: `IAMFullAccess` (or `iam:CreateRole`, `iam:DeleteRole`, `iam:GetRole`, `iam:AttachRolePolicy`, `iam:DetachRolePolicy`, `iam:PutRolePolicy`, `iam:DeleteRolePolicy`, `iam:PassRole` on `clearway-*` roles)
- Backend services: `AWSLambda_FullAccess`, `AmazonAPIGatewayAdministrator`, `AmazonDynamoDBFullAccess`, `AmazonSSMFullAccess`, `AmazonEventBridgeSchedulerFullAccess`
- Frontend hosting: `AWSAmplifyAdminAccess`

## 2. SSM Parameter Store Secrets (Create Before Deploying)

`backend/src/lib/secrets.mjs` resolves API keys from `process.env` locally, and from SSM Parameter Store (`WithDecryption: true`) on AWS Lambda.

Create these two `SecureString` parameters in `ap-south-1` using the default KMS key `alias/aws/ssm`:

| Parameter Name | Type | Value |
| --- | --- | --- |
| `/clearway/mappls-static-key` | `SecureString` | Mappls static REST key (`MAPPLS_STATIC_KEY`) |
| `/clearway/google-weather-key` | `SecureString` | Google Weather API key (`GOOGLE_WEATHER_API_KEY`) |

Example CLI commands:

```bash
aws ssm put-parameter --region ap-south-1 --name "/clearway/mappls-static-key" --type "SecureString" --value "<MAPPLS_STATIC_KEY>" --overwrite
aws ssm put-parameter --region ap-south-1 --name "/clearway/google-weather-key" --type "SecureString" --value "<GOOGLE_WEATHER_API_KEY>" --overwrite
```

Do not store `VITE_MAPPLS_BROWSER_KEY` or `VITE_API_BASE_URL` in backend SSM. Set those in Amplify build environment variables.

## 3. Data, API Gateway, and Scheduler Resources

| Resource | Logical ID | Exact Configuration |
| --- | --- | --- |
| DynamoDB Table | `WeatherCacheTable` | Billing: `PAY_PER_REQUEST`. Partition key: `pk` (`String` / `S`). No sort key, no GSI. TTL enabled on attribute `ttl` (epoch seconds, used via `GetCommand` and `PutCommand` in `backend/src/lib/cache.mjs`). |
| HTTP API (v2) | `ClearwayApi` | Throttling: `ThrottlingBurstLimit: 25`, `ThrottlingRateLimit: 10`. CORS methods: `GET, POST, OPTIONS`. CORS header: `Content-Type`. CORS origins: `AllowedOrigin` parameter + `http://localhost:5173` + `http://localhost:5174`. |
| EventBridge Scheduler | `HourlyRefresh` (`ScheduleV2`) | Schedule: `rate(60 minutes)`. Target: `DataRefreshFunction`. Execution role trust principal: `scheduler.amazonaws.com` with `lambda:InvokeFunction` on `DataRefreshFunction` ARN. |

## 4. Lambda Functions and Runtime IAM Roles

Common settings across all 7 functions (`template.yaml` `Globals.Function`):
- Runtime: `nodejs24.x`
- Architecture: `arm64`
- Memory: `256` MB
- Code root: `backend/` (requires `@aws-sdk/client-dynamodb`, `@aws-sdk/client-ssm`, `@aws-sdk/lib-dynamodb` from `backend/package.json`)
- Environment variables:
  - `WEATHER_CACHE_TABLE`: `<WeatherCacheTable name>`
  - `MAPPLS_STATIC_KEY_PARAM`: `/clearway/mappls-static-key`
  - `GOOGLE_WEATHER_KEY_PARAM`: `/clearway/google-weather-key`
  - `OPEN_METEO_URL`: `https://api.open-meteo.com/v1/forecast`

Every Lambda execution role requires trust principal `lambda.amazonaws.com` and `AWSLambdaBasicExecutionRole` (CloudWatch Logs).

| Function | Handler | Timeout | Trigger / Route | Extra IAM Policies |
| --- | --- | --- | --- | --- |
| `HealthFunction` | `src/handlers/health.handler` | `15s` | `GET /api/health` | None |
| `AutosuggestFunction` | `src/handlers/autosuggest.handler` | `15s` | `GET /api/autosuggest` | `ssm:GetParameter` on `arn:aws:ssm:ap-south-1:<ACCOUNT_ID>:parameter/clearway/mappls-*` |
| `RouteAnalysisFunction` | `src/handlers/routeAnalysis.handler` | `25s` | `POST /api/route-analysis` | `ssm:GetParameter` on `.../clearway/*` + `DynamoDBCrudPolicy` on `WeatherCacheTable` |
| `SectorRerouteFunction` | `src/handlers/sectorReroute.handler` | `25s` | `POST /api/sector-reroute` | `ssm:GetParameter` on `.../clearway/*` + `DynamoDBCrudPolicy` on `WeatherCacheTable` |
| `CorridorsFunction` | `src/handlers/corridors.handler` | `20s` | `GET /api/corridors` | `ssm:GetParameter` on `.../clearway/*` + `DynamoDBCrudPolicy` on `WeatherCacheTable` |
| `DataRefreshFunction` | `src/handlers/dataRefresh.handler` | `30s` | EventBridge `rate(60 minutes)` | `ssm:GetParameter` on `.../clearway/*` + `DynamoDBCrudPolicy` on `WeatherCacheTable` |
| `ReportsFunction` | `src/handlers/reports.handler` | `10s` | `GET /api/reports`, `POST /api/reports` | `DynamoDBCrudPolicy` on `WeatherCacheTable` |

## 5. Deploy Backend with AWS SAM

Install production backend dependencies, build, and deploy from the repository root:

```bash
npm --prefix backend install --omit=dev
sam build --template-file template.yaml
sam deploy --guided --region ap-south-1 --stack-name clearway-backend
```

Copy the `ApiUrl` stack output (example: `https://<api-id>.execute-api.ap-south-1.amazonaws.com`).

## 6. Host Frontend on AWS Amplify and Connect

1. Connect the Git repository in AWS Amplify (`ap-south-1`).
2. Configure build settings for `frontend/`:
   - App root: `frontend`
   - Build command: `npm ci && npm run build`
   - Output directory: `dist`
3. Add Amplify environment variables (matching `.env.example`):
   - `VITE_API_BASE_URL`: `<ApiUrl from SAM output>`
   - `VITE_MAPPLS_BROWSER_KEY`: `<Mappls browser SDK key>`
4. Update the SAM stack parameter `AllowedOrigin` to the deployed Amplify `https://...amplifyapp.com` URL so browser CORS requests pass:

```bash
sam deploy --region ap-south-1 --stack-name clearway-backend --parameter-overrides AllowedOrigin=https://<your-app>.amplifyapp.com
```

## 7. Smoke Check After Connection

1. Run the automated smoke test script from the repository root:
   ```bash
   node scripts/smoke-test.mjs https://<api-id>.execute-api.ap-south-1.amazonaws.com https://<your-app>.amplifyapp.com
   ```
2. Verify `GET <ApiUrl>/api/health` returns `200 OK` with `cacheMode: "dynamodb"`.
3. Verify `GET <ApiUrl>/api/corridors` returns 6 highway points.
4. Open the Amplify URL and run a route search in `#planner`.

## 8. Security & Operations Checklist

- Enable MFA on all IAM users (avoid console access without MFA) and prefer least-privilege scoped policies over broad `*FullAccess` managed policies once initial provisioning is complete.
- Never store API keys in `.env` inside Git or in frontend Amplify variables for server-only keys (`MAPPLS_STATIC_KEY`, `GOOGLE_WEATHER_API_KEY`).
- Review CloudWatch Logs under `/aws/lambda/Clearway*` after deployments and confirm `WeatherCacheTable` TTL (`ttl`) and `ClearwayHourlyRefresh` (`rate(60 minutes)`) remain active.

