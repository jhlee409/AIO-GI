# Plan-only unless explicitly applied. Provision dedicated identities without deploying or revoking existing roles.
param(
    [switch]$Apply,
    [string[]]$WebDeployer = @(),
    [string[]]$AnalysisDeployer = @()
)
$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../config/runtime-identities.json') -Raw | ConvertFrom-Json
$project = $config.project
$region = $config.region
$webMember = "serviceAccount:$($config.web)"
$analysisMember = "serviceAccount:$($config.analysis)"

# The retired shared runtime is used only for building. The authenticated operator attaches the new runtime accounts.
if ("serviceAccount:$($config.legacy)" -in @($WebDeployer + $AnalysisDeployer)) {
    throw 'Use the actual deployment operator; the former shared runtime is a build-only worker.'
}
foreach ($principal in @($WebDeployer + $AnalysisDeployer)) {
    if ($principal -notmatch '^(user|serviceAccount):[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') { throw 'Specify an explicit user:email or serviceAccount:email deployment principal.' }
}

function New-Binding($type, $resource, $role, $member) {
    [pscustomobject]@{ type = $type; resource = $resource; role = $role; member = $member }
}
$bindings = @(
    foreach ($role in $config.customRoles) {
        $name = "projects/$project/roles/$($role.id)"
        switch ($role.scope) {
            'project' { New-Binding 'project' $project $name $webMember }
            'bucket' { New-Binding 'bucket' "gs://$($config.bucket)" $name $webMember }
            'web-self' { New-Binding 'service-account' $config.web $name $webMember }
            'queue' { New-Binding 'queue' $config.queue $name $webMember }
            default { throw 'Unrecognized IAM binding scope' }
        }
    }
    New-Binding 'service-account' $config.dispatcher 'roles/iam.serviceAccountUser' $webMember
    New-Binding 'run-service' $config.analysisService 'roles/run.invoker' $webMember
    foreach ($secret in $config.webSecrets) { New-Binding 'secret' $secret 'roles/secretmanager.secretAccessor' $webMember }
    foreach ($deployer in ($WebDeployer | Sort-Object -Unique)) { New-Binding 'service-account' $config.web 'roles/iam.serviceAccountUser' $deployer }
    foreach ($deployer in ($AnalysisDeployer | Sort-Object -Unique)) { New-Binding 'service-account' $config.analysis 'roles/iam.serviceAccountUser' $deployer }
)
$plan = [ordered]@{
    dryRun = -not $Apply; project = $project; createAccounts = @($config.web, $config.analysis)
    customRoles = $config.customRoles; bindings = $bindings
    analysisDataAccess = 'Exact verified EMT object generation READER ACL; no project or bucket-wide runtime data role.'
    legacyPermissions = 'Preserved; do not revoke the existing runtime account before both cutovers and dependency audit.'
    deploymentPrincipalsRequired = ($WebDeployer.Count -eq 0 -or $AnalysisDeployer.Count -eq 0)
    deploy = $false
}
if (!$Apply) { $plan | ConvertTo-Json -Depth 12; return }
if($plan.deploymentPrincipalsRequired) { throw 'Specify the actual web and analysis deployment principals before applying IAM grants.' }

function Invoke-Gcloud([string[]]$Arguments) {
    & gcloud.cmd @Arguments --quiet
    if ($LASTEXITCODE -ne 0) { throw ('Google Cloud command failed: ' + ($Arguments[0..1] -join ' ')) }
}
function Read-Gcloud([string[]]$Arguments) {
    $output = Invoke-Gcloud ($Arguments + @('--format=json'))
    return (($output -join "`n") | ConvertFrom-Json)
}
function AccountId([string]$email) { return $email.Split('@')[0] }

# Check all current resources before creating anything. Object ACLs are essential to this design.
$bucket = Read-Gcloud @('storage','buckets','describe',"gs://$($config.bucket)","--project=$project")
if ($bucket.uniform_bucket_level_access -ne $false) { throw 'The analysis ACL plan requires the existing fine-grained bucket. No bucket setting is changed.' }
foreach ($service in @($config.webService,$config.analysisService)) {
    $current = Read-Gcloud @('run','services','describe',$service,"--region=$region","--project=$project")
    $expected = if($service -eq $config.webService) {$config.web} else {$config.analysis}
    if($current.spec.template.spec.serviceAccountName -notin @($config.legacy,$expected)) { throw "Unexpected existing runtime identity for $service" }
}
$null = Read-Gcloud @('tasks','queues','describe',$config.queue,"--location=$region","--project=$project")
$null = Read-Gcloud @('iam','service-accounts','describe',$config.dispatcher,"--project=$project")
foreach($secret in $config.webSecrets) { $null = Read-Gcloud @('secrets','describe',$secret,"--project=$project") }
$services = Read-Gcloud @('services','list','--enabled',"--project=$project")
if ('iamcredentials.googleapis.com' -notin @($services | ForEach-Object {$_.config.name})) { throw 'Enable IAM Credentials API separately before using signed URLs.' }

# Refuse to silently broaden identities or alter unrelated existing roles.
$projectPolicy = Read-Gcloud @('projects','get-iam-policy',$project)
$allowedWebRoles = @($bindings | Where-Object {$_.type -eq 'project'} | ForEach-Object {$_.role})
foreach($binding in $projectPolicy.bindings) {
    if($analysisMember -in $binding.members) { throw 'Analysis runtime already has a project-wide IAM grant; review it before continuing.' }
    if($webMember -in $binding.members -and $binding.role -notin $allowedWebRoles) { throw 'Web runtime already has an unexpected project role; review it before continuing.' }
}
$bucketPolicy = Read-Gcloud @('storage','buckets','get-iam-policy',"gs://$($config.bucket)","--project=$project")
foreach($binding in $bucketPolicy.bindings) {
    if($analysisMember -in $binding.members) { throw 'Analysis runtime already has bucket-wide access; review it before continuing.' }
    if($webMember -in $binding.members -and $binding.role -ne "projects/$project/roles/aioGiStorageObjects") { throw 'Web runtime has an unexpected bucket role; review it before continuing.' }
}
$existingAccounts = @(Read-Gcloud @('iam','service-accounts','list',"--project=$project"))
$existingRoles = @(Read-Gcloud @('iam','roles','list',"--project=$project"))
foreach($role in $config.customRoles) {
    $existingRole = $existingRoles | Where-Object {$_.name -eq "projects/$project/roles/$($role.id)"}
    if($existingRole) {
        $definition = Read-Gcloud @('iam','roles','describe',$role.id,"--project=$project")
        if($definition.deleted -or $definition.stage -eq 'DISABLED' -or (($definition.includedPermissions | Sort-Object) -join ',') -ne (($role.permissions | Sort-Object) -join ',')) { throw "Existing role differs: $($role.id)" }
    }
}
foreach($identity in @($config.web,$config.analysis)) {
    $existing = $existingAccounts | Where-Object {$_.email -eq $identity}
    if($existing -and $existing.disabled) { throw "Existing runtime account disabled: $identity" }
}
foreach($identity in @($config.web,$config.analysis)) {
    if($identity -notin @($existingAccounts | ForEach-Object {$_.email})) {
        Invoke-Gcloud @('iam','service-accounts','create',(AccountId $identity),"--project=$project","--display-name=$(AccountId $identity)")
    }
}
foreach($role in $config.customRoles) {
    if("projects/$project/roles/$($role.id)" -notin @($existingRoles | ForEach-Object {$_.name})) {
        Invoke-Gcloud @('iam','roles','create',$role.id,"--project=$project","--title=$($role.title)","--description=$($role.title)","--permissions=$($role.permissions -join ',')",'--stage=GA')
    }
}
foreach($binding in $bindings) {
    $common = @("--project=$project","--member=$($binding.member)","--role=$($binding.role)")
    switch($binding.type) {
        'project' { Invoke-Gcloud (@('projects','add-iam-policy-binding',$binding.resource,'--condition=None')+$common) }
        'bucket' { Invoke-Gcloud (@('storage','buckets','add-iam-policy-binding',$binding.resource)+$common) }
        'queue' { Invoke-Gcloud (@('tasks','queues','add-iam-policy-binding',$binding.resource,"--location=$region")+$common) }
        'service-account' { Invoke-Gcloud (@('iam','service-accounts','add-iam-policy-binding',$binding.resource)+$common) }
        'run-service' { Invoke-Gcloud (@('run','services','add-iam-policy-binding',$binding.resource,"--region=$region")+$common) }
        'secret' { Invoke-Gcloud (@('secrets','add-iam-policy-binding',$binding.resource)+$common) }
        default { throw 'Unexpected resource binding type' }
    }
}
Write-Output 'Dedicated identity grants prepared. No service deployment, key creation, bucket ACL setting change or legacy role revocation was performed.'
