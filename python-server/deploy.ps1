# Python Server Deployment Script for Cloud Run
# PowerShell version (Artifact Registry)

# Configuration
$PROJECT_ID = "amcgi-bulletin"
$SERVICE_NAME = "emt-video-analysis"
$REGION = "asia-northeast3"
$AR_REPOSITORY = "emt-video-analysis"
$IMAGE_NAME = "${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPOSITORY}/${SERVICE_NAME}:latest"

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

Write-Host "Deploying to Cloud Run..." -ForegroundColor Green
gcloud run deploy $SERVICE_NAME `
  --image $IMAGE_NAME `
  --platform managed `
  --region $REGION `
  --no-allow-unauthenticated `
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
