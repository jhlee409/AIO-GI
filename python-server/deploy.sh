#!/bin/bash
set -euo pipefail

# Configuration
PROJECT_ID="amcgi-bulletin"
SERVICE_NAME="emt-video-analysis"
REGION="asia-northeast3"
IMAGE_NAME="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"

echo "Building Docker image..."
docker build -t ${IMAGE_NAME} .

echo "Pushing image to Google Container Registry..."
docker push ${IMAGE_NAME}

echo "Deploying to Cloud Run..."
gcloud run deploy ${SERVICE_NAME} \
  --image ${IMAGE_NAME} \
  --platform managed \
  --region ${REGION} \
  --no-allow-unauthenticated \
  --memory 2Gi \
  --cpu 4 \
  --concurrency 1 \
  --update-env-vars "EMTL_TRACKING_WORKERS=4,ALLOWED_STORAGE_BUCKET=amcgi-bulletin.appspot.com,ALLOWED_VIDEO_PREFIX=Simulator_training/EMT/EMT_result/" \
  --timeout 300 \
  --max-instances 10 \
  --project ${PROJECT_ID}

echo "Deployment complete!"
echo "Service URL:"
gcloud run services describe ${SERVICE_NAME} --region ${REGION} --format 'value(status.url)'

