#!/bin/bash
set -euo pipefail

# Configuration (Artifact Registry)
PROJECT_ID="amcgi-bulletin"
SERVICE_NAME="emt-video-analysis"
REGION="asia-northeast3"
AR_REPOSITORY="emt-video-analysis"
IMAGE_NAME="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPOSITORY}/${SERVICE_NAME}:latest"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_SERVICE_ACCOUNT="$(awk '$1 == "_RUNTIME_SERVICE_ACCOUNT:" {print $2}' "${SCRIPT_DIR}/cloudbuild.yaml")"
case "${RUNTIME_SERVICE_ACCOUNT}" in
  481900880726-compute@developer.gserviceaccount.com|aio-gi-analysis-runtime@amcgi-bulletin.iam.gserviceaccount.com) ;;
  *) echo 'Unexpected analysis runtime identity' >&2; exit 1 ;;
esac

echo "Ensuring Artifact Registry repository exists..."
if ! gcloud artifacts repositories describe "${AR_REPOSITORY}" --location "${REGION}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${AR_REPOSITORY}" \
    --repository-format=docker \
    --location="${REGION}" \
    --project="${PROJECT_ID}" \
    --description="EMT video analysis Cloud Run container images"
fi

echo "Building Docker image..."
docker build -t "${IMAGE_NAME}" .

echo "Pushing image to Artifact Registry..."
docker push "${IMAGE_NAME}"

echo "Deploying to Cloud Run..."
gcloud run deploy "${SERVICE_NAME}" \
  --image "${IMAGE_NAME}" \
  --platform managed \
  --region "${REGION}" \
  --no-allow-unauthenticated \
  --service-account "${RUNTIME_SERVICE_ACCOUNT}" \
  --memory 2Gi \
  --cpu 4 \
  --concurrency 1 \
  --update-env-vars "EMTL_TRACKING_WORKERS=4,ALLOWED_STORAGE_BUCKET=amcgi-bulletin.appspot.com,ALLOWED_VIDEO_PREFIX=Simulator_training/EMT/EMT_result/" \
  --timeout 300 \
  --max-instances 10 \
  --project "${PROJECT_ID}"

echo "Deployment complete!"
echo "Service URL:"
gcloud run services describe "${SERVICE_NAME}" --region "${REGION}" --project "${PROJECT_ID}" --format 'value(status.url)'
