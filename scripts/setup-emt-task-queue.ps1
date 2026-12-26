# Provision only the dedicated EMT Cloud Tasks queue and dispatcher service account.
# Run -Apply before Hosting deployment. Run -Apply -ActivateReconciler after deployment.
param(
    [switch]$Apply,
    [switch]$ActivateReconciler
)
$ErrorActionPreference = 'Stop'
$project = 'amcgi-bulletin'
$region = 'asia-northeast3'
$queue = 'emt-analysis'
$service = 'ssramcgibulletin'
$dispatcherId = 'emt-task-dispatcher'
$dispatcher = "$dispatcherId@$project.iam.gserviceaccount.com"
$expectedOrigin = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app'
$reconcileJob = 'emt-job-reconcile'

function Invoke-Gcloud([string[]]$Arguments) {
    & gcloud.cmd @Arguments
    if ($LASTEXITCODE -ne 0) { throw ('Google Cloud command failed: ' + ($Arguments[0..1] -join ' ')) }
}

if (!$Apply) {
    Write-Output "Plan only: enable Cloud Tasks/Scheduler, provision $queue and $dispatcher, and grant narrowly scoped invocation/enqueue permissions."
    Write-Output 'Run with -Apply, deploy Hosting manually, then run with -Apply -ActivateReconciler.'
    return
}

# Confirm the exact app and worker origin rather than granting access to another project/service.
$serviceJson = Invoke-Gcloud @('run','services','describe',$service,"--region=$region","--project=$project",'--format=json')
$ssr = ($serviceJson -join "`n") | ConvertFrom-Json
$origin = $ssr.status.url.TrimEnd('/')
$ssrIdentity = $ssr.spec.template.spec.serviceAccountName
if ($origin -ne $expectedOrigin -or !$ssrIdentity -or (!$ssrIdentity.EndsWith('@developer.gserviceaccount.com') -and !$ssrIdentity.EndsWith("@$project.iam.gserviceaccount.com"))) {
    throw 'Unexpected Cloud Run worker URL or runtime identity.'
}
$projectNumber = ((Invoke-Gcloud @('projects','describe',$project,'--format=value(projectNumber)')) -join '').Trim()
if ($projectNumber -notmatch '^\d+$') { throw 'Invalid project number.' }
$taskAgent = "service-$projectNumber@gcp-sa-cloudtasks.iam.gserviceaccount.com"

Invoke-Gcloud @('services','enable','cloudtasks.googleapis.com','cloudscheduler.googleapis.com',"--project=$project",'--quiet')
& gcloud.cmd iam service-accounts describe $dispatcher "--project=$project" --format='value(email)' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Invoke-Gcloud @('iam','service-accounts','create',$dispatcherId,'--display-name=EMT task dispatcher',"--project=$project",'--quiet')
}

& gcloud.cmd tasks queues describe $queue "--location=$region" "--project=$project" --format='value(name)' 2>$null | Out-Null
$queueAction = if ($LASTEXITCODE -eq 0) { 'update' } else { 'create' }
Invoke-Gcloud @('tasks','queues',$queueAction,$queue,"--location=$region","--project=$project",
    '--max-concurrent-dispatches=2','--max-dispatches-per-second=1','--max-attempts=12',
    '--max-retry-duration=2700s','--min-backoff=30s','--max-backoff=120s','--max-doublings=2','--quiet')
$runtimeConfig = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../config/runtime-identities.json') -Raw | ConvertFrom-Json
$queueRole = if ($ssrIdentity -eq $runtimeConfig.web) { "projects/$project/roles/aioGiTaskCreate" } else { 'roles/cloudtasks.enqueuer' }
Invoke-Gcloud @('tasks','queues','add-iam-policy-binding',$queue,"--location=$region","--project=$project",
    "--member=serviceAccount:$ssrIdentity","--role=$queueRole",'--quiet')
foreach ($identity in @($ssrIdentity,$taskAgent)) {
    Invoke-Gcloud @('iam','service-accounts','add-iam-policy-binding',$dispatcher,"--project=$project",
        "--member=serviceAccount:$identity",'--role=roles/iam.serviceAccountUser','--quiet')
}
Invoke-Gcloud @('run','services','add-iam-policy-binding',$service,"--region=$region","--project=$project",
    "--member=serviceAccount:$dispatcher",'--role=roles/run.invoker','--quiet')

if ($ActivateReconciler) {
    # An older Hosting release must not be activated accidentally; the new private endpoint
    # rejects an unauthenticated POST with 403 even before receiving a valid task.
    $result = Invoke-WebRequest -Uri ($origin + '/api/internal/emt-worker') -Method Post -ContentType 'application/json' -Body '{}' -SkipHttpErrorCheck -TimeoutSec 20
    if ($result.StatusCode -ne 403) { throw 'The new authenticated worker endpoint has not been deployed yet.' }
    & gcloud.cmd scheduler jobs describe $reconcileJob "--location=$region" "--project=$project" --format='value(name)' 2>$null | Out-Null
    $jobAction = if ($LASTEXITCODE -eq 0) { 'update' } else { 'create' }
    $headerFlag = if ($jobAction -eq 'update') { '--update-headers=Content-Type=application/json' } else { '--headers=Content-Type=application/json' }
    $bodyFile = Join-Path ([IO.Path]::GetTempPath()) ('aio-gi-emt-reconcile-' + [Guid]::NewGuid().ToString('N') + '.json')
    try {
        [IO.File]::WriteAllText($bodyFile, '{"action":"reconcile"}', [Text.UTF8Encoding]::new($false))
        Invoke-Gcloud @('scheduler','jobs',$jobAction,'http',$reconcileJob,"--location=$region","--project=$project",
            '--schedule=*/2 * * * *','--time-zone=Asia/Seoul',"--uri=$origin/api/internal/emt-worker",
            '--http-method=POST',"--message-body-from-file=$bodyFile",$headerFlag,
            "--oidc-service-account-email=$dispatcher","--oidc-token-audience=$origin",'--attempt-deadline=480s','--quiet')
    } finally {
        if (Test-Path -LiteralPath $bodyFile -PathType Leaf) { Remove-Item -LiteralPath $bodyFile }
    }
    Write-Output 'EMT queue and reconciliation are configured.'
} else {
    Write-Output 'EMT queue ready. Deploy Hosting, then activate the reconciliation scheduler.'
}

