# Read-only inventory by default. Run -Apply only after the authenticated
# evaluation download page is deployed and tested for owner/instructor/admin.
param([switch]$Apply, [switch]$VerifiedReportDownload, [string]$Project = 'amcgi-bulletin')
$ErrorActionPreference = 'Stop'
if ($Project -ne 'amcgi-bulletin') { throw 'Unexpected project.' }
if ($Apply -and !$VerifiedReportDownload) { throw 'Verify the deployed private report download before applying.' }
$bucket = 'amcgi-bulletin.appspot.com'
$token = (& gcloud.cmd auth print-access-token --quiet)
if ($LASTEXITCODE -ne 0 -or !$token) { throw 'Cloud authorization unavailable.' }
$headers = @{ Authorization = 'Bearer ' + ($token -join '').Trim(); 'x-goog-user-project' = $Project }
$configUri = 'https://identitytoolkit.googleapis.com/admin/v2/projects/' + $Project + '/config'
$config = Invoke-RestMethod -Uri $configUri -Headers $headers -TimeoutSec 30
$prefix = 'Simulator_training/EMT/EMT_result/'
$objects = @()
$page = $null
do {
    $url = 'https://storage.googleapis.com/storage/v1/b/' + $bucket + '/o?projection=full&maxResults=1000&fields=nextPageToken%2Citems(name%2Cgeneration%2Cmetageneration%2Cacl(entity%2Crole)%2Cmetadata)&prefix=' + [uri]::EscapeDataString($prefix)
    if ($page) { $url += '&pageToken=' + [uri]::EscapeDataString($page) }
    $result = Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 30
    $objects += @($result.items | Where-Object { $_.name -match '^Simulator_training/EMT/EMT_result/[^/]+-EMT(?:-L)?_result\.txt$' })
    $page = $result.nextPageToken
} while ($page)
$public = @($objects | Where-Object { @($_.acl | Where-Object { $_.entity -in @('allUsers', 'allAuthenticatedUsers') }).Count })
$withTokens = @($objects | Where-Object { $_.metadata.firebaseStorageDownloadTokens })
[pscustomobject]@{ Mode = if ($Apply) {'Apply'} else {'ReadOnly'}; EvaluationReports = $objects.Count; PublicReports = $public.Count; ReportsWithDownloadTokens = $withTokens.Count; SignupAlreadyDisabled = $config.client.permissions.disabledUserSignup -eq $true } | ConvertTo-Json
if (!$Apply) { return }

# The user has approved the application step separately. Target only the exact evaluation files.
foreach ($file in $objects) {
    $objectUri = 'https://storage.googleapis.com/storage/v1/b/' + $bucket + '/o/' + [uri]::EscapeDataString($file.name)
    $generationParam = '?generation=' + [uri]::EscapeDataString([string]$file.generation)
    foreach ($entry in @($file.acl | Where-Object { $_.entity -in @('allUsers', 'allAuthenticatedUsers') })) {
        $aclUri = $objectUri + '/acl/' + $entry.entity + $generationParam
        Invoke-RestMethod -Method Delete -Uri $aclUri -Headers $headers -TimeoutSec 30 | Out-Null
    }
    if ($file.metadata.firebaseStorageDownloadTokens) {
        $current = Invoke-RestMethod -Uri ($objectUri + $generationParam + '&projection=full') -Headers $headers -TimeoutSec 30
        if ($current.generation -ne $file.generation) { throw 'Evaluation report generation changed.' }
        $metadata = @{}
        foreach ($prop in $current.metadata.PSObject.Properties) { $metadata[$prop.Name] = $prop.Value }
        $metadata['firebaseStorageDownloadTokens'] = $null
        $patchUri = $objectUri + $generationParam + '&ifMetagenerationMatch=' + $current.metageneration
        Invoke-RestMethod -Method Patch -Uri $patchUri -Headers $headers -ContentType 'application/json' -Body (@{metadata=$metadata}|ConvertTo-Json -Depth 4 -Compress) -TimeoutSec 30 | Out-Null
    }
}
# Disable direct client signups without changing existing accounts/passwords.
$body = @{client=@{permissions=@{disabledUserSignup=$true}}} | ConvertTo-Json -Depth 5 -Compress
Invoke-RestMethod -Method Patch -Uri ($configUri + '?updateMask=client.permissions.disabledUserSignup') -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30 | Out-Null
'Public evaluation access and client signup policy updated. Read-only inventory should be rechecked.'
