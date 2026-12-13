> Archived experiment. The workflow is disabled. Do not follow these historical release steps. See [Render deployment](../../docs/DEPLOYMENT.md).

# EC2 staging runbook · SSH verified, deployment blocked by memory

## 13 December 2026 · Existing Mumbai host

The operator's AWS console showed a Free plan with 79 days remaining and USD 174.99 in credits at capture. The CLI rejected the configured credentials, so live balances, individual service allowances and the exact expiry remain unverified. The operator created the t3.micro. No resources were added during inspection. The cost example below describes a different machine.

The ED25519 host fingerprint matched the operator's EC2 console log. A pinned SSH session confirmed Ubuntu 26.04.1 LTS on x86_64, two vCPUs, completed cloud-init and a running system. The 10 GiB disk had 6.6 GiB free on the root filesystem. Only SSH listened on non-loopback TCP addresses. Docker, Nginx and Certbot were absent.

| Capacity check | Measured | Release requirement |
|---|---:|---:|
| Available RAM before Docker | 601,916 then 620,340 KiB | 770,000 KiB for one API worker |
| Total RAM | 930,396 KiB | 1,750,000 KiB minimum for two workers |
| Swap | 0 | No swap assumed |

The API and gateway limits alone total 448 MiB for one worker. Docker, other host processes and image builds also need memory. Keep the existing release checks. Do not count swap as RAM. No installation, secret transfer, certificate issuance, deployment or hosted load test occurred. Continue local experiments until a configuration passes preflight within the approved budget. Recheck capacity after Docker startup before any release. Skip the launch instructions for an existing host.

## 1 · Resolve eligibility first

1. Sign into the intended AWS account with MFA. Open **Billing and Cost Management → Free Tier** and check Current plan, status, days remaining and actual usage for EC2, EBS, IPv4 and data transfer. On the updated sign-up experience use **AWS Settings → Billing → Current plan → Credits remaining**. Otherwise use **Billing and Cost Management → Credits**. Record each applicable credit's remaining amount, eligible services and expiration, including pending consumption from other workloads. Check **Bills → current month → Charges by service**. [AWS Free Tier FAQ](https://aws.amazon.com/free/free-tier-faqs/) and [usage tracking](https://docs.aws.amazon.com/accounts/latest/reference/bcm-lite-free-tier-track.html).
2. Refresh the existing AWS CLI login locally with your normal credential provider. For an already configured IAM Identity Center profile use `aws sso login --profile PROFILE` and select it with AWS_PROFILE. Do not post credentials, session tokens or account IDs in chat. An authorized read-only identity needs the corresponding Free Tier and EC2 describe permissions. Recheck using the following commands.

```sh
aws freetier get-account-plan-state --region us-east-1 --query '[accountPlanType,accountPlanStatus,accountPlanRemainingCredits,accountPlanExpirationDate]'
aws freetier get-free-tier-usage --region us-east-1
aws ec2 describe-instance-types --region ap-south-1 --filters Name=free-tier-eligible,Values=true --query 'InstanceTypes[].[InstanceType,VCpuInfo.DefaultVCpus,MemoryInfo.SizeInMiB]'
aws ec2 describe-instance-type-offerings --region ap-south-1 --location-type availability-zone --filters Name=instance-type,Values=t3.small
```

3. Cross-check the exact region, instance, Ubuntu AMI and storage in **EC2 → Launch instance** without launching. A product eligibility flag alone cannot establish a zero bill. New AWS Free plans typically end at six months or credit exhaustion, whichever comes first. Older accounts have different rules. [AWS EC2 eligibility](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html).
4. **Stop** if coverage of every cost, remaining quota, expiration or eligibility is uncertain, if any charge or upgrade could be required, or if approval is absent. Temporary credits cannot guarantee an indefinite ₹0 service. Prefer keeping the local lab. Never activate paid plans, trials or paid dependencies. Set free billing alerts if available and a calendar teardown deadline well before expiry. Alerts and billing data can lag and do not impose a hard cap.

### Illustrative Mumbai costs before credits

USD, Linux shared On-Demand, 730 hours, one auto-assigned IPv4 and one 12 GiB gp3 root disk at included IOPS and throughput. The candidate is x86 t3.small with 2 vCPUs and 2 GiB for a two-worker pilot. Actual eligibility is unverified. No reserved commitment. The public Mumbai catalog also listed t4g.small at $0.0112/hour. It requires ARM validation and the release script intentionally rejects it.

| Item | Unit price | Monthly illustration |
|---|---:|---:|
| t3.small | $0.0224/hour | $16.352 |
| gp3 | $0.0912/GB-month | $1.0944 |
| One public IPv4 | $0.005/hour | $3.65 |
| First 100 GB outbound shared globally if still available | $0 | $0 |
| Total before credits, excluding tax and excess transfer | | **$21.0964** |

[Regional EC2 and EBS catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) · [IPv4 pricing](https://aws.amazon.com/vpc/pricing/) · [Regional internet transfer catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/ap-south-1/index.csv). The first paid outbound band is $0.1093/GB in Mumbai. Count responses and outbound database and Redis traffic. A two-hour illustration including prorated disk and IP is about $0.058 before credits, assuming immediate disk deletion and no excess transfer. Disk cost continues while stopped. Reprice at approval. No paid domain, snapshot, load balancer, NAT, hosted runner, premium monitoring or public IP reservation is budgeted.

## 2 · Only after verification and explicit authorization

1. Choose Mumbai, **EC2 → Instances → Launch instances**, one instance, Canonical Ubuntu Server 24.04 LTS x86_64, standard image without Pro or Marketplace fees. Choose t3.small only if approved and covered. Choose an existing SSH key. Use an existing public subnet with internet gateway and auto-assigned public IPv4. No Elastic IP. Require IMDSv2 with hop limit 1 and no instance role. Select Standard CPU credit mode instead of Unlimited, basic monitoring only. Choose one encrypted 12 GiB gp3 root volume with delete on termination and default AWS-managed key. No extra volumes. Recheck summary before launch.
2. Security group inbound TCP 443 from approved testing IPs only, TCP 22 from the operator and private deploy runner's fixed egress /32 only. No ports 80, 3000, 5432, 6379 or 9777. No public SSH. Disable unused IPv6. Restrict outbound to required DNS, HTTPS and Neon TLS 5432 where feasible. Ubuntu package mirrors may require HTTP during setup. Use an existing DNS name under your control and point its A record at the assigned address. The address can change after stop and start. If a free DNS name, trusted runner or secure access is unavailable, stay local.
3. Install Docker Engine and Compose following [Docker's signed Ubuntu repository instructions](https://docs.docker.com/engine/install/ubuntu/). Install git, curl and certbot with apt. Keep Docker root-only. Run the following as the operator. Use a dedicated host. Journald settings apply host-wide.

```sh
sudo apt-get update
sudo apt-get install -y git curl certbot
sudo docker compose version
sudo docker pull nginx:stable-alpine
sudo install -d -m 700 /etc/ticket /opt/ticket /opt/ticket/releases
sudo install -d /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=persistent\nSystemMaxUse=128M\nMaxRetentionSec=7day\n' | sudo tee /etc/systemd/journald.conf.d/ticket.conf >/dev/null
sudo systemctl restart systemd-journald
sudo journalctl --flush
sudo certbot certonly --manual --preferred-challenges dns --cert-name ticket-stage -d api.example.org
```

Replace the example hostname with your approved name. Complete the DNS TXT challenge before continuing. Only this host's staging certificates should be in the mounted directory. Manual DNS requires manual renewal before expiry and a gateway reload. Check the chain, hostname and dates. Do not serve self-signed certificates. The API uses persistent bounded journald logs. Docker rotates gateway logs at three 8 MiB files, lost on replacement. Never log request bodies or authorization headers.

4. Prepare a **separate Neon staging branch** using the [existing role and migration instructions](../../docs/POSTGRESQL.md). Apply migrations separately with the direct migration role. Never install that credential here. Set runtime timeouts on the staging role. Verify that the endpoint and role differ from production. Verify Upstash Free staging isolation and current command allowance before two-worker operation. Redis is used only for shared login and registration limits. Without approved Redis stay on one worker with memory limits. No cloud cache. The host is a single point of failure.
5. Create `/etc/ticket/staging.env` as root with permissions 0600 using sudoedit. Use the following names and replace every placeholder. No spaces or shell expansion. Use percent-encoded database credentials. Nothing from this file goes in Git, Vercel or workflow inputs.

```dotenv
API_HOST=api.example.org
WEB_ORIGIN=https://your-staging-web.example.org
STAGING_DATABASE_URL=postgresql://ROLE:PASSWORD@ep-STAGE-pooler.REGION.aws.neon.tech/DB?sslmode=require
STAGE_KEY=REPLACE_WITH_DISTINCT_BASE64URL_SECRET
WORKERS=2
LIMIT_MODE=redis
STAGING_UPSTASH_REDIS_REST_URL=https://STAGING.upstash.io
STAGING_UPSTASH_REDIS_REST_TOKEN=REPLACE_WITH_STAGING_TOKEN
```

The two-worker target shares six pooled Neon connections. Confirm capacity first. Each worker is capped at 320 MiB and 0.65 CPU. Nginx is capped at 128 MiB and 0.25 CPU. The installer checks available memory and disk, but builds can still exhaust a small host. Do not increase resources automatically. The private replicas use the Phase 8 Dockerfile. Nginx uses the same service DNS, round robin, keepalive and limited GET failover. Only customer routes are public. Health probes are internal. Recurring liveness checks do not issue SQL, so idle staging traffic can subside. Deployment probes every worker for database readiness before starting the gateway. Runtime database failures still require monitoring. These checks do not guarantee free usage. Browser admin operations require another explicitly approved private access path. Vercel staging uses the existing frontend project with VITE_API_URL set to the HTTPS origin and an exact matching CORS origin. No production changes.

## 3 · Manual GitHub Actions and rollback

The workflow is disabled unless enabled explicitly on reviewed main after merge. No automatic pull request or push deployments. Only an existing isolated, trusted Linux self-hosted runner with no incremental charges is eligible. Never run untrusted PR jobs on that runner. If the private repository plan lacks required protections, do not upgrade or enable the workflow. Use manual operator review and the host gate.

1. Configure a read-only GitHub deploy key for this repository on the host under root. Pin GitHub's SSH host key from a trusted source. As root clone the bare repository into `/opt/ticket/source.git` with `git clone --bare git@github.com:2601Gautam/event-ticket-booking-system.git /opt/ticket/source.git`. Install the reviewed release.sh from this directory as root-owned `/usr/local/sbin/ticket-release` mode 0700. Keep it independent of workflow checkout.
2. Create a dedicated unprivileged ticketdeploy SSH user, outside the docker group, with password authentication disabled. Allow only its deployment public key. In its authorized_keys prepend `restrict,command="sudo -n /usr/local/sbin/ticket-release \"$SSH_ORIGINAL_COMMAND\""` to that key. Use visudo to allow only `ticketdeploy ALL=(root) NOPASSWD: /usr/local/sbin/ticket-release`. The command accepts only a fixed operation and a full SHA. Pin the EC2 host key out of band on the runner. Configure its SSH alias ticket-stage with User ticketdeploy, HostName, IdentitiesOnly yes and the private key stored on that runner alone.
3. Configure the repository environment ec2-staging with protected main only and required reviewers where available. Use an isolated runner group and label ticket-stage-private. Protect main, workflow edits and the environment. After separate cost approval, authorize exactly one operation at the host. As root set SHA to the reviewed main commit, OP to deploy or rollback. Confirm the file values and previous image first.

```sh
umask 077
printf '%s %s %s\n' "$OP" "$SHA" "$(sha256sum /etc/ticket/staging.env | cut -d' ' -f1)" > /etc/ticket/approved-release
chmod 600 /etc/ticket/approved-release
```

4. Set repository variable EC2_STAGING_ALLOWED to true only for the approved window. Select **Actions → Approved EC2 staging release → Run workflow → main**, choose the matching operation and disable the variable afterward. Remove any unused permit. The root script consumes it once, checks main for deployments, builds a SHA-tagged image and recreates the bounded services. It checks every replica and verifies TLS and an unauthenticated 401 through the gateway. This can briefly interrupt service. Verify external HTTPS from an allowed browser, rejected admin paths, successful sign-in, synthetic booking, cancellation, inventory and logs before declaring success.
5. Failed activation attempts the previous local image and Compose configuration. Manual rollback uses a new permit with OP=rollback and current workflow SHA, selecting the retained previous release. Retain both local images and configs. Rollback shares current secrets and schema. Never undo data or migrations automatically. A failed rollback requires operator intervention. For teardown disable the workflow, remove the permit, terminate the approved host, verify volume deletion, IP release and billing, remove stale DNS and revoke temporary access.

## 4 · Deferred cloud verification

No cloud timings exist. After separate approval and verified deployment, compare one and two workers on the same host using Redis limits for both, identical SHA, Neon staging, six total connections and equal dataset. Record that aggregate API quotas double. Use only synthetic accounts and events. Start at one client, warm up, then run three short windows at each qualified level. Record successful throughput, p95, failures, per-worker counts from gateway logs, cgroup CPU and memory, staging-only PostgreSQL session counts and recovery from one controlled worker stop. Do not install the lab driver or expose its telemetry. Use a separate approved read-only observer for database activity. Keep hosted results distinct from [local baselines](../../docs/phases/8/PHASE8-BENCHMARK.md). Stop on the local latency or error gates, host pressure, credit depletion risk or uncertain usage. Preallocate no more than 10% of verified remaining free allowances and stop before half that allocation is consumed. If usage cannot be bounded in advance, do not start.
