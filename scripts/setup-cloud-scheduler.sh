#!/usr/bin/env bash
# Same two-stage activation as setup-cloud-scheduler.ps1. Requires gcloud, curl and Python 3.
set -euo pipefail
project=amcgi-bulletin
region=asia-northeast3
job=cleanup-emt-visualization
identity_id=education-cleanup-scheduler
identity="$identity_id@$project.iam.gserviceaccount.com"
expected_origin=https://ssramcgibulletin-zgt3jh5alq-du.a.run.app
apply=false
activate=false
for argument in "$@"; do
    case "$argument" in --apply) apply=true ;; --activate) activate=true ;; *) echo "Unknown argument: $argument" >&2; exit 1 ;; esac
done
if ! $apply; then
    echo 'Plan only. Deploy Hosting, run --apply and verify successful plan, then --apply --activate.'
    exit 0
fi
origin="$(gcloud run services describe ssramcgibulletin --region="$region" --project="$project" --format='value(status.url)')"
if [[ "${origin%/}" != "$expected_origin" ]]; then echo 'Unexpected SSR origin.' >&2; exit 1; fi
uri="$expected_origin/api/cleanup-emt-visualization"
probe="$(curl -sS --max-time 20 -D - -o /dev/null -X POST -H 'Content-Type: application/json' -d '{"action":"plan"}' "$uri")"
if ! grep -qi '^x-aio-cleanup-version: 2' <<< "$probe" || ! grep -Eq '^HTTP/[^ ]+ 401' <<< "$probe"; then
    echo 'Deploy the new cleanup route before configuration.' >&2; exit 1
fi
operation=create
header='--headers=Content-Type=application/json'
if previous="$(gcloud scheduler jobs describe "$job" --location="$region" --project="$project" --format='json(state,httpTarget.uri,httpTarget.body,httpTarget.oidcToken,lastAttemptTime,status,userUpdateTime)' 2>/dev/null)"; then
    operation=update; header=--clear-headers
fi
action=plan
if $activate; then
    if [[ "$operation" != update ]]; then echo 'Run --apply first.' >&2; exit 1; fi
    printf '%s' "$previous" | python3 -c 'import sys,json,base64,datetime
p=json.load(sys.stdin); h=p["httpTarget"]; parse=lambda s: datetime.datetime.fromisoformat(s.replace("Z","+00:00")); assert p["state"]=="ENABLED" and h["uri"]==sys.argv[1] and h["oidcToken"]["serviceAccountEmail"]==sys.argv[2] and json.loads(base64.b64decode(h["body"]))["action"]=="plan" and p.get("status",{}).get("code",0)==0 and parse(p["lastAttemptTime"])>=parse(p["userUpdateTime"]), "Successful authenticated plan required"' "$uri" "$identity"
    action=prune
else
    if ! gcloud iam service-accounts describe "$identity" --project="$project" --format='value(email)' >/dev/null 2>&1; then
        gcloud iam service-accounts create "$identity_id" --project="$project" --display-name='Education cleanup scheduler' --quiet
    fi
    gcloud run services add-iam-policy-binding ssramcgibulletin --region="$region" --project="$project" --member="serviceAccount:$identity" --role=roles/run.invoker --quiet >/dev/null
fi
gcloud scheduler jobs "$operation" http "$job" --location="$region" --project="$project" --schedule='0 * * * *' --time-zone=Asia/Seoul --uri="$uri" --http-method=POST --message-body="{\"action\":\"$action\"}" "$header" --oidc-service-account-email="$identity" --oidc-token-audience="$expected_origin" --attempt-deadline=300s --description='Authenticated education retention and visualization cleanup' --quiet >/dev/null
gcloud scheduler jobs run "$job" --location="$region" --project="$project" --quiet
echo "Configured and invoked authenticated cleanup action: $action. Verify Scheduler success and count log."
