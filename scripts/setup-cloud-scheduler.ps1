# Configure the authenticated hourly retention job after deploying the new route.
# Default: print the plan. -Apply runs a non-deleting plan; -Apply -Activate enables pruning.
param([switch]$Apply, [switch]$Activate)
$ErrorActionPreference = 'Stop'
$project = 'amcgi-bulletin'
$region = 'asia-northeast3'
$job = 'cleanup-emt-visualization'
$identityId = 'education-cleanup-scheduler'
$identity = "$identityId@$project.iam.gserviceaccount.com"
$expectedOrigin = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app'

function Invoke-Gcloud([string[]]$Arguments) {
    & gcloud.cmd @Arguments
    if ($LASTEXITCODE -ne 0) { throw ('Google Cloud command failed: ' + ($Arguments[0..1] -join ' ')) }
}
if (!$Apply) {
    Write-Output 'Plan only: configure hourly OIDC cleanup (submitted MP4/AVI 5 days, generated frames 3 hours, temporary upload intents 7 days).'
    Write-Output 'Deploy Hosting manually, run -Apply for the non-deleting plan, verify it, then run -Apply -Activate.'
    return
}
$origin = ((gcloud run services describe ssramcgibulletin --region=$region --project=$project --format='value(status.url)') -join '').Trim().TrimEnd('/')
if ($LASTEXITCODE -ne 0 -or $origin -ne $expectedOrigin) { throw 'Unexpected SSR origin.' }
$uri = "$origin/api/cleanup-emt-visualization"
$probe = Invoke-WebRequest -Uri $uri -Method Post -ContentType 'application/json' -Body '{"action":"plan"}' -SkipHttpErrorCheck -TimeoutSec 20
if ($probe.StatusCode -ne 401 -or $probe.Headers['X-AIO-Cleanup-Version'] -ne '2') { throw 'Deploy the new authenticated cleanup route before configuration.' }

$existingJson = & gcloud.cmd scheduler jobs describe $job "--location=$region" "--project=$project" '--format=json(state,httpTarget.uri,httpTarget.body,httpTarget.oidcToken,lastAttemptTime,status,userUpdateTime)' 2>$null
$hasJob = $LASTEXITCODE -eq 0
if ($Activate) {
    if (!$hasJob) { throw 'Run -Apply and verify the scheduled plan first.' }
    $previous = ($existingJson -join "`n") | ConvertFrom-Json
    $body = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$previous.httpTarget.body)) | ConvertFrom-Json
    if ($previous.state -ne 'ENABLED' -or !$previous.userUpdateTime -or $previous.httpTarget.uri -ne $uri -or $previous.httpTarget.oidcToken.serviceAccountEmail -ne $identity -or $body.action -ne 'plan' -or !$previous.lastAttemptTime -or [int]$previous.status.code -ne 0 -or [DateTimeOffset]$previous.lastAttemptTime -lt [DateTimeOffset]$previous.userUpdateTime) {
        throw 'A successful authenticated plan after configuration is required before starting deletion.'
    }
} else {
    & gcloud.cmd iam service-accounts describe $identity "--project=$project" '--format=value(email)' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { Invoke-Gcloud @('iam','service-accounts','create',$identityId,"--project=$project",'--display-name=Education cleanup scheduler','--quiet') }
    Invoke-Gcloud @('run','services','add-iam-policy-binding','ssramcgibulletin',"--region=$region","--project=$project","--member=serviceAccount:$identity",'--role=roles/run.invoker','--quiet') | Out-Null
}
$action = if ($Activate) { 'prune' } else { 'plan' }
$operation = if ($hasJob) { 'update' } else { 'create' }
$headerFlag = if ($hasJob) { '--clear-headers' } else { '--headers=Content-Type=application/json' }
$bodyFile = Join-Path ([IO.Path]::GetTempPath()) ('aio-gi-cleanup-'+[Guid]::NewGuid().ToString('N')+'.json')
try {
    [IO.File]::WriteAllText($bodyFile, ('{"action":"'+$action+'"}'), [Text.UTF8Encoding]::new($false))
    Invoke-Gcloud @('scheduler','jobs',$operation,'http',$job,"--location=$region","--project=$project",'--schedule=0 * * * *','--time-zone=Asia/Seoul',"--uri=$uri",'--http-method=POST',"--message-body-from-file=$bodyFile",$headerFlag,"--oidc-service-account-email=$identity","--oidc-token-audience=$origin",'--attempt-deadline=300s','--description=Authenticated education retention and visualization cleanup','--quiet') | Out-Null
} finally {
    if (Test-Path -LiteralPath $bodyFile -PathType Leaf) { Remove-Item -LiteralPath $bodyFile }
}
Invoke-Gcloud @('scheduler','jobs','run',$job,"--location=$region","--project=$project",'--quiet') | Out-Null
Write-Output "Configured and invoked authenticated cleanup action: $action. Check Cloud Run [automatic-cleanup] count log and Scheduler success."
