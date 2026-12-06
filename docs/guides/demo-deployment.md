# Deploy and reset the public demo

DBV-57 runs one disposable DBVision instance at `https://demo.dbvision.delenclosnathan.fr`. The visitor shares one account and can run read-only SQL against the synthetic shop. The app stores live sessions in a 64 MiB tmpfs. Restarting it restores the initial SQLite file and signs everyone out. Postgres keeps the synthetic data in a separate volume. [ADR-0019](../adr/0019-run-the-public-demo-as-a-read-only-shared-account-enforced-by-the-server.md)

## Prepare the deployment

1. Use a Dokploy **Docker Compose** service sourced from a checkout of the released commit. Set the Compose path to `deploy/demo/compose.yaml`. Enable **Isolated Deployments** and **Create env file**. Use one replica, keep Compose service names unchanged, and leave **Domains** empty. The checked-in Traefik configuration supplies the only public routers. [Dokploy Compose settings](https://docs.dokploy.com/docs/core/docker-compose) · [Isolated Deployments](https://docs.dokploy.com/docs/core/docker-compose/utilities)
2. Verify that DNS for the demo hostname resolves to the Dokploy host. Verify that its Traefik supports file-provider router hierarchies (v3.6 or later) and has the `web` and `websecure` entry points and `letsencrypt` resolver. Traefik must see client peer IPs for the per-IP limits. Keep forwarded headers untrusted on direct ingress and verify the source addresses if there is another proxy. Check the existing header-size and request-read limits on those entry points. [Dokploy domains](https://docs.dokploy.com/docs/core/domains) · [Traefik routing](https://doc.traefik.io/traefik/v3.6/reference/routing-configuration/http/routing/multi-layer-routing/) · [Traefik entry points](https://doc.traefik.io/traefik/v3.6/reference/install-configuration/entrypoints/)
3. Use a disabled **Dokploy Server** job with **Run Now** to run host operations from the Dokploy container when it shares `/etc/dokploy` with the host at the same path. Confirm Docker access with `docker ps --format '{{.Names}}' | wc -l` and `docker compose version`. Stop if either command fails. Use the same commit as the Dokploy service to stage the public Postgres files in a stable directory outside Dokploy's checkout. Use a new directory when promoting a release.

   ```sh
   init_dir=/etc/dokploy/dbvision-demo/postgres-init
   install -d -m 0755 "$init_dir"
   install -m 0644 dev/seed/postgres.sql deploy/demo/reader.sql deploy/demo/postgres.conf "$init_dir/"
   install -m 0555 deploy/demo/init-postgres.sh "$init_dir/"
   ```

Enter the non-confidential values in the service's **Environment** tab. Generate the four private values on the deploy host or load them from the operator's secret store into `/etc/dokploy/dbvision-demo/.runtime.env` with mode `0600`. Pass this file as a second `--env-file` in the Dokploy Compose command, after the generated `deploy/demo/.env`. Use both files for the offline bootstrap as well. Keep both files readable only by the deploy operator and keep resolved Compose configuration out of the logs.

| Variable | Value or consumer |
| --- | --- |
| `DBVISION_IMAGE_TAG`, `DBVISION_IMAGE_DIGEST` | Select the same signed release image for the seed and the app. Use a version tag and a digest beginning with `sha256:`. Verify it with the [release procedure](../development/releases.md). |
| `DEMO_POSTGRES_INIT_DIR` | Absolute path to the staged Postgres files on the deploy host. |
| `DEMO_SEED_VOLUME` | A new named volume, for example `dbvision-demo-seed-r1`. Record the previous name for rollback. |
| `BETTER_AUTH_SECRET` | App only. Use a separate random secret of at least 32 characters. |
| `DBVISION_MASTER_KEY` | App and bootstrap. Use the base64 encoding of 32 random bytes. |
| `DEMO_POSTGRES_OWNER_PASSWORD` | Postgres only. Use a separate random password for the bootstrap owner. |
| `DEMO_POSTGRES_READER_PASSWORD` | Postgres and bootstrap. The app receives the credential sealed in SQLite. |
| `DEMO_VISITOR_EMAIL`, `DEMO_VISITOR_PASSWORD` | Bootstrap only. The visitor password must meet Better Auth's requirements. Publish these two credentials after acceptance. |

The original release reference is `ghcr.io/nathandelenclos/dbvision:1.0.0@sha256:d16a35ecd658d10b295c7bd835d8a01d9bc7e901b5a67c31bf82feb5bd088717`. That image predates the offline bootstrap. Use the first release containing `src/server/demo-bootstrap.ts` or a newer verified version.

Review the signed DBVision image's vulnerability scan before promoting its digest. Dokploy rebuilds `dbvision-demo-postgres:18.7-alpine` from [`postgres.Dockerfile`](../../deploy/demo/postgres.Dockerfile) without the build cache at each promotion. The Dockerfile pins the official Alpine base, upgrades its packages and removes `gosu`. PostgreSQL starts as UID 999, so its entrypoint skips the root-only `gosu` branch. Keep the demo routers offline during a promotion until the scan and acceptance checks pass.

The December 6, 2026 Dokploy build reported zero HIGH and CRITICAL findings on `linux/amd64`. For each rebuild, apply the [release policy](../development/releases.md) to all findings. A HIGH or CRITICAL finding with a fix, or a CRITICAL finding reachable through visitor SQL, blocks publication. For any HIGH or CRITICAL finding without a fix, record its reachability and mitigation. Obtain maintainer approval for any exception and record its owner and expiry, within 90 days or sooner if the risk requires. The DBVision maintainer rescans the running image weekly and moves the pinned base digest when an upstream rebuild carries the fixes. Take ingress offline if a rescan fails the policy. Keep the previously accepted image available for rollback.

## Create the seed and start the services

1. On a first deployment, trigger Dokploy **Deploy** with the new seed volume still absent and the Traefik file still uninstalled. Compose stops at the missing external volume. This first attempt allows Dokploy to materialize the service's Environment file next to the main Compose file. If it fails earlier, fix the configuration before continuing.
2. On the deploy host, change to the Dokploy checkout used for the staged files. Set `demo_project` to the Dokploy Compose service's generated name and `volume` to the exact `DEMO_SEED_VOLUME` value. Set `env_file` to the absolute path of the generated `.env` and `runtime_env` to the private file's path.

   ```sh
   chmod 0600 "$env_file" "$runtime_env"
   docker volume create "$volume"
   docker compose --env-file "$env_file" --env-file "$runtime_env" \
     --project-name "${demo_project}-seed" \
     -f deploy/demo/bootstrap.compose.yaml run --rm --no-deps bootstrap
   ```

   Expect `Demo seed created.` The container has no network and writes a closed `dbvision.db`. A second run refuses to replace an existing seed. Regenerate the seed in a fresh volume when promoting an image or rotating the master key or visitor password. For reader credential rotation, coordinate the Postgres password change with the new seed before restarting the app.
3. Deploy or redeploy the service in Dokploy. Wait for the app and Postgres to become healthy. Verify only the app and Postgres belong to this Compose project and that they share its isolated network with Traefik. Neither may publish a port or join `dokploy-network`. App health requires a successfully copied seed and Postgres health requires the reader to query the seeded shop.
4. With ingress offline, confirm the Dokploy build used the approved checkout commit, [Dockerfile](../../deploy/demo/postgres.Dockerfile) and base digest in that file. Check the build log on the demo host and confirm the image ID and architecture match the running service. Keep the source commit, base digest, deployment log reference and resulting image ID together as evidence. Set `postgres_container` to the single container with the demo project's Compose label and service `postgres`. Run the following in the Dokploy Server job with Bash, `set -e` and `set -o pipefail`.

   ```sh
   postgres_image_id=$(docker inspect --format '{{.Image}}' "$postgres_container")
   evidence_dir=/etc/dokploy/dbvision-demo/evidence
   umask 077
   install -d -m 0700 "$evidence_dir"
   sbom=$(mktemp "$evidence_dir/.sbom.XXXXXX")
   trap 'rm -f -- "$sbom"' EXIT
   docker image save "$postgres_image_id" | docker run --rm -i --entrypoint /bin/sh \
     aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e -ec '
       cat > /tmp/postgres.tar
       trivy image --input /tmp/postgres.tar --scanners vuln --severity HIGH,CRITICAL >&2
       trivy image --input /tmp/postgres.tar --format cyclonedx
       trivy image --input /tmp/postgres.tar --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 >&2
     ' > "$sbom"
   mv "$sbom" "$evidence_dir/${postgres_image_id#sha256:}.cdx.json"
   ```

   Keep ingress offline if any command fails or the remaining findings do not meet the release policy. Retain the completed SBOM and scan evidence under the image ID. Use the same command against the running image for the weekly rescan.
5. Install [`deploy/demo/traefik.yaml`](../../deploy/demo/traefik.yaml) as a dedicated dynamic file in Dokploy's Traefik file provider. Its routers use the service and middleware declared in Compose. The API parent limits all API calls to 60 requests per minute per peer IP with burst 20 and a 32 KiB request body. The email sign-in child further limits sign-ins to 10 per minute per peer IP with burst 5 and at most four requests in flight across the host. Confirm that the demo routers loaded before opening the demo.

## Schedule the hourly reset

In Dokploy, replace the disabled **Dokploy Server** job's preflight commands with the script below. Use `0 * * * *` in UTC. Replace `REPLACE_WITH_EXACT_COMPOSE_PROJECT` with the generated project name and confirm it against the deployed app's `com.docker.compose.project` label. Use **Run Now** for acceptance before enabling the hourly schedule. [Dokploy Schedule Jobs](https://docs.dokploy.com/docs/core/schedule-jobs)

```sh
#!/bin/sh
set -efu
project=REPLACE_WITH_EXACT_COMPOSE_PROJECT
ids=$(docker ps -aq \
  --filter "label=com.docker.compose.project=$project" \
  --filter 'label=com.docker.compose.service=app')
set -- $ids
if [ "$#" -ne 1 ]; then
  echo "Expected exactly one app container for $project, found $#." >&2
  exit 1
fi

docker restart "$1" >/dev/null
attempt=0
while [ "$attempt" -lt 30 ]; do
  if [ "$(docker inspect --format '{{.State.Health.Status}}' "$1")" = healthy ]; then
    echo "Demo reset and healthy."
    exit 0
  fi
  attempt=$((attempt + 1))
  sleep 2
done
echo "The app did not become healthy after the demo reset." >&2
exit 1
```

## Verify before publishing

- Check the public HTTP URL redirects to HTTPS, HTTPS validates with the expected hostname, and `GET /api/health` returns 200. Confirm `GET /api/capabilities` reports `demoMode: true`, and `GET /api/sign-up` reports `open: false`.
- With a visitor session, call the API directly. Verify 403 `unavailable-in-demo` when signing up, changing the password, creating or testing a connection, accessing AI/settings or SQL history, and calling MCP. Verify the shop still opens and an ordinary `SELECT` succeeds.
- From a test IP with fresh rate-limit buckets, send a burst to `GET /api/health` and another to `POST /api/auth/sign-in/email` with invalid input. Check 429 at the configured bursts and verify that sign-ins also consume the shared API quota. Allow each bucket to refill before testing its next burst. Send a body larger than 32 KiB to the sign-in endpoint after refill and check 413. Verify peer-IP isolation with a second trusted test source.
- Sign in twice in separate sessions and use **Run Now** on the reset job. Verify it reports a healthy app, both old sessions are invalid, a new sign-in succeeds, and the same shop remains readable. Check that the Postgres container was not restarted.
- Require the CI test `src/server/demo/postgres-role.integration.test.ts` to pass on the release commit. It uses the deployment SQL on PostgreSQL 18 and checks the reader's privileges, limits and statement timeout. Review app, proxy and Postgres logs for absence of SQL text, request bodies, cookies and credentials during acceptance.
- On the deploy host, check the running containers' effective capabilities, no-new-privileges, seccomp and any configured AppArmor or SELinux confinement. Check the CPU, memory, PID and log limits and the ownership and size of the app tmpfs. Resolve failed runtime checks before publishing.

The maintainer can approve an additional host egress firewall policy. Its intended allowlist is app-to-Postgres on TCP 5432 and replies to Traefik ingress on TCP 3000. Validate the IPv4 and IPv6 policies using operator-controlled destinations after a restart. The deployment above works with Dokploy isolation alone.

## Roll back

Remove the dedicated Traefik file to take the demo offline and pause the reset job. Confirm the public host no longer reaches the app. To roll back, restore the previous compatible image digest, seed volume and matching credentials together. Redeploy, repeat the acceptance checks, then restore routing and resume the job. Keep the synthetic Postgres volume and previous seed while diagnosing so the prior deployment can be restored.

For a credential incident, take ingress offline first. Rotate the affected values in Dokploy and in Postgres if a database password was exposed. Build a fresh seed if the master key, reader password or visitor login changes. Run the reset and verify that the revoked login or session cannot be reused before restoring ingress.

PostgreSQL lets any role change its own password and its own defaults for session settings such as `statement_timeout`. No grant removes that. DBVision runs each visitor statement alone in a `READ ONLY` transaction, which refuses `ALTER ROLE`, on a connection it then closes. The CI test covers this path. If the Postgres health check fails on the reader login, or `SELECT setconfig FROM pg_db_role_setting` no longer matches `reader.sql`, take ingress offline and stop the service. Remove the Postgres data volume and redeploy, so the init scripts recreate the shop and the reader. Then find how a statement left the read-only transaction before restoring ingress.
