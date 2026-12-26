# Python Server Deployment Script for Cloud Run
# PowerShell version (Artifact Registry)

param([switch]$CloudBuild)

# Configuration
$PROJECT_ID = "amcgi-bulletin"
$SERVICE_NAME = "emt-video-analysis"
$REGION = "asia-northeast3"
$AR_REPOSITORY = "emt-video-analysis"
$IMAGE_NAME = "${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPOSITORY}/${SERVICE_NAME}:latest"
$configuredIdentity = Select-String -LiteralPath (Join-Path $PSScriptRoot 'cloudbuild.yaml') -Pattern '^\s*_RUNTIME_SERVICE_ACCOUNT:\s*(\S+)\s*$'
if (@($configuredIdentity).Count -ne 1) { throw 'Missing selected runtime identity in cloudbuild.yaml' }
$RUNTIME_SERVICE_ACCOUNT = $configuredIdentity.Matches[0].Groups[1].Value
if ($RUNTIME_SERVICE_ACCOUNT -notin @('481900880726-compute@developer.gserviceaccount.com','aio-gi-analysis-runtime@amcgi-bulletin.iam.gserviceaccount.com')) { throw 'Unexpected analysis runtime identity' }

Write-Host "Ensuring Artifact Registry repository exists..." -ForegroundColor Green
gcloud artifacts repositories describe $AR_REPOSITORY --location $REGION --project $PROJECT_ID 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    gcloud artifacts repositories create $AR_REPOSITORY `
      --repository-format=docker `
      --location=$REGION `
      --project=$PROJECT_ID `
      --description="EMT video analysis Cloud Run container images"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Failed to create Artifact Registry repository!" -ForegroundColor Red
        exit 1
    }
}

if ($CloudBuild) {
    Write-Host "Submitting the build with the current Cloud Build worker..." -ForegroundColor Green
    $buildId = gcloud.cmd builds submit $PSScriptRoot --config (Join-Path $PSScriptRoot 'cloudbuild.yaml') --project=$PROJECT_ID --region=global --async --format='value(id)'
    if ($LASTEXITCODE -ne 0 -or $buildId -notmatch '^[a-f0-9-]{36}$') { throw 'Cloud Build submission failed' }
    Write-Host "Build ID: $buildId" -ForegroundColor Cyan
    # CLOUD_LOGGING_ONLY builds do not stream through the standard builds log command.
    # Poll the build itself and deploy only its successful immutable image tag.
    $lastStatus = ''
    do {
        $buildStatus = gcloud.cmd builds describe $buildId --project=$PROJECT_ID --region=global --format='value(status)'
        if ($LASTEXITCODE -ne 0 -or !$buildStatus) { throw 'Cannot read Cloud Build status' }
        if ($buildStatus -ne $lastStatus) {
            Write-Host "Cloud Build status: $buildStatus"
            $lastStatus = $buildStatus
        }
        if ($buildStatus -in @('PENDING','QUEUED','WORKING')) { Start-Sleep -Seconds 5 }
    } while ($buildStatus -in @('PENDING','QUEUED','WORKING'))
    if ($buildStatus -ne 'SUCCESS') { throw "Cloud Build did not succeed: $buildStatus; inspect build $buildId" }
    $IMAGE_NAME = "${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPOSITORY}/${SERVICE_NAME}:$buildId"
} else {
    Write-Host "Building Docker image..." -ForegroundColor Green
    docker build -t $IMAGE_NAME .

    if ($LASTEXITCODE -ne 0) {
        Write-Host "Docker build failed!" -ForegroundColor Red
        exit 1
    }

    Write-Host "Pushing image to Artifact Registry..." -ForegroundColor Green
    docker push $IMAGE_NAME

    if ($LASTEXITCODE -ne 0) {
        Write-Host "Docker push failed!" -ForegroundColor Red
        exit 1
    }
}

Write-Host "Deploying to Cloud Run..." -ForegroundColor Green
gcloud run deploy $SERVICE_NAME `
  --image $IMAGE_NAME `
  --platform managed `
  --region $REGION `
  --no-allow-unauthenticated `
  --service-account $RUNTIME_SERVICE_ACCOUNT `
  --memory 2Gi `
  --cpu 4 `
  --concurrency 1 `
  --update-env-vars "EMTL_TRACKING_WORKERS=4,ALLOWED_STORAGE_BUCKET=amcgi-bulletin.appspot.com,ALLOWED_VIDEO_PREFIX=Simulator_training/EMT/EMT_result/" `
  --timeout 300 `
  --max-instances 10 `
  --project $PROJECT_ID

if ($LASTEXITCODE -ne 0) {
    Write-Host "Cloud Run deployment failed!" -ForegroundColor Red
    exit 1
}

Write-Host "`nDeployment complete!" -ForegroundColor Green
Write-Host "Service URL:" -ForegroundColor Cyan
gcloud run services describe $SERVICE_NAME --region $REGION --project $PROJECT_ID --format 'value(status.url)'
