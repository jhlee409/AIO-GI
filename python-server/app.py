"""
EMT Video Analysis Server
Whole-view EMT roll-P95 and EMT-L turn50 grading service.
The earlier SVM implementation below is retained only for historical comparison.
"""
from flask import Flask, request, jsonify
from flask_cors import CORS
import cv2
import numpy as np
from sklearn import svm
from sklearn.preprocessing import MinMaxScaler
import json
import math
import os
import re
import tempfile
from google.cloud import storage
import logging
import base64
from io import BytesIO

app = Flask(__name__)
_allowed_cors_origins = [origin.strip() for origin in os.environ.get('ALLOWED_CORS_ORIGINS', '').split(',') if origin.strip()]
if _allowed_cors_origins:
    CORS(app, resources={r"/*": {"origins": _allowed_cors_origins}})
logging.basicConfig(level=logging.INFO)

DEFAULT_MAX_VIDEO_DOWNLOAD_BYTES = 500 * 1024 * 1024  # 500 MiB guard for Cloud Run /tmp tmpfs

# Initialize Google Cloud Storage client
storage_client = storage.Client()


def _safe_temp_video_path(temp_dir: str, video_path: str) -> str:
    """Build a safe destination path inside temp_dir regardless of GCS object naming."""
    _, ext = os.path.splitext(os.path.basename(video_path.rstrip('/\\')))
    safe_ext = ext if re.fullmatch(r'\.[A-Za-z0-9]{1,8}', ext) else '.bin'
    return os.path.join(temp_dir, f'input_video{safe_ext}')


def _tracking_workers() -> int:
    raw = os.environ.get("EMTL_TRACKING_WORKERS", "1").strip()
    try:
        workers = int(raw)
    except ValueError as error:
        raise RuntimeError(f"Invalid EMTL_TRACKING_WORKERS configuration: {raw!r}") from error
    if workers < 1:
        raise RuntimeError(f"EMTL_TRACKING_WORKERS must be >= 1, got {workers}")
    return workers


def _validate_storage_target(bucket_name: str, video_path: str):
    """Enforce safe GCS object paths and optional deployment bucket/prefix allowlists."""
    if ('..' in video_path.split('/') or '\\' in video_path or video_path.startswith('/')
            or any(ord(ch) < 32 for ch in video_path)):
        return "Invalid videoPath", 400
    allowed_bucket = os.environ.get("ALLOWED_STORAGE_BUCKET", "").strip()
    if allowed_bucket and bucket_name != allowed_bucket:
        return "Bucket is not allowed", 403
    allowed_prefix = os.environ.get("ALLOWED_VIDEO_PREFIX", "").strip()
    if allowed_prefix and not video_path.startswith(allowed_prefix):
        return "Video path prefix is not allowed", 403
    return None


def download_from_storage(bucket_name: str, source_path: str, destination_path: str):
    """Download file from Firebase Storage with pre-download size guard for Cloud Run /tmp tmpfs."""
    try:
        logging.info(f"Attempting to download gs://{bucket_name}/{source_path}")
        bucket = storage_client.bucket(bucket_name)
        blob = bucket.blob(source_path)
        
        # Check if file exists and enforce max size before writing into in-memory /tmp tmpfs
        if not blob.exists():
            raise FileNotFoundError(f"File not found: gs://{bucket_name}/{source_path}")
        if hasattr(blob, "reload"):
            blob.reload()
        max_bytes = int(os.environ.get("MAX_VIDEO_DOWNLOAD_BYTES", str(DEFAULT_MAX_VIDEO_DOWNLOAD_BYTES)))
        if getattr(blob, "size", None) is not None and blob.size > max_bytes:
            raise ValueError(f"동영상 파일 용량이 허용 한도({max_bytes // (1024 * 1024)}MB)를 초과합니다.")
        
        blob.download_to_filename(destination_path)
        logging.info(f"Downloaded {source_path} to {destination_path}")
        
        # Verify file was downloaded
        if not os.path.exists(destination_path):
            raise FileNotFoundError(f"Download failed: file not found at {destination_path}")
        
        file_size = os.path.getsize(destination_path)
        logging.info(f"File size: {file_size} bytes")
    except Exception as e:
        logging.error(f"Error downloading from storage: {e}", exc_info=True)
        raise


def upload_to_storage(bucket_name: str, destination_path: str, file_data: bytes, content_type: str = 'image/jpeg'):
    """Legacy visualization helper retained for historical reference; never makes objects public."""
    try:
        bucket = storage_client.bucket(bucket_name)
        blob = bucket.blob(destination_path)
        blob.upload_from_string(file_data, content_type=content_type)
        logging.info(f"Uploaded to gs://{bucket_name}/{destination_path}")
        return f"gs://{bucket_name}/{destination_path}"
    except Exception as e:
        logging.error(f"Error uploading to storage: {e}", exc_info=True)
        raise


def analyze_video(video_path: str, x_train_path: str, is_admin: bool = False, version: str = 'EMT', create_visualization: bool = True, bucket_name: str = None, visualization_base_path: str = None):
    """Legacy SVM comparison only; neither active analysis route calls this function."""
    # Open video
    camera = cv2.VideoCapture(video_path)
    if not camera.isOpened():
        raise ValueError("동영상 파일을 열 수 없습니다.")

    length = int(camera.get(cv2.CAP_PROP_FRAME_COUNT))
    frame_rate = camera.get(cv2.CAP_PROP_FPS)
    duration = length / frame_rate
    width = int(camera.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(camera.get(cv2.CAP_PROP_FRAME_HEIGHT))

    # Validate duration (버전별 검증 기준 적용, 관리자는 검증 건너뛰기)
    # 버전 정보 정규화
    version_normalized = str(version).strip().upper() if version else 'EMT'
    min_duration = 190 if version_normalized == 'EMT-L' else 300  # EMT-L: 3분10초 ~ 3분30초 / EMT: 5분 ~ 5분30초
    max_duration = 210 if version_normalized == 'EMT-L' else 330  # EMT-L: 3분30초
    range_text = '3분10초에서 3분30초' if version_normalized == 'EMT-L' else '5분에서 5분30초'
    
    # 관리자 모드가 아니어도 항상 로그 출력
    logging.info(f"Video duration validation: version={version} (normalized={version_normalized}), duration={duration:.2f}s, min={min_duration}s, max={max_duration}s, isAdmin={is_admin}")
    
    if not is_admin:
        if not (min_duration <= duration <= max_duration):
            minutes = int(duration // 60)
            seconds = int(duration % 60)
            error_msg = f"동영상의 길이가 {range_text}를 벗어납니다. 현재: {minutes}분 {seconds}초"
            logging.warning(f"Duration validation failed: {error_msg} (version={version}, normalized={version_normalized}, duration={duration:.2f}s, expected range: {min_duration}-{max_duration}s)")
            raise ValueError(error_msg)
    else:
        # 관리자 모드에서는 검증은 건너뛰지만 로그는 출력
        if not (min_duration <= duration <= max_duration):
            minutes = int(duration // 60)
            seconds = int(duration % 60)
            logging.info(f"Admin mode: Duration validation would fail but skipped (version={version_normalized}, duration={duration:.2f}s ({minutes}분 {seconds}초), expected range: {min_duration}-{max_duration}s ({range_text}))")
        else:
            logging.info(f"Admin mode: Duration validation passed (version={version_normalized}, duration={duration:.2f}s, expected range: {min_duration}-{max_duration}s)")

    # Process frames
    pts = []
    frame_count = 0
    detected_frames = 0
    # 마커 검출 정보 저장: {frame_number: (center_x, center_y, radius)}
    marker_detections = {}

    while True:
        ret, frame = camera.read()
        if not ret:
            break

        frame_count += 1

        try:
            hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)

            green_lower = np.array([40, 40, 40], np.uint8)
            green_upper = np.array([80, 255, 255], np.uint8)
            green = cv2.inRange(hsv, green_lower, green_upper)

            # 노이즈 제거를 위한 모폴로지 연산
            kernel = np.ones((5, 5), np.uint8)
            green = cv2.morphologyEx(green, cv2.MORPH_OPEN, kernel)
            green = cv2.morphologyEx(green, cv2.MORPH_CLOSE, kernel)

            # 윤곽선 검출
            contours, hierarchy = cv2.findContours(green, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

            # 크기가 200-8000 픽셀 사이인 윤곽선만 필터링
            filtered_contours = []
            for contour in contours:
                area = cv2.contourArea(contour)
                if 200 <= area <= 8000:
                    filtered_contours.append(contour)

            if len(filtered_contours) > 0:
                # 가장 큰 윤곽선 찾기
                c = max(filtered_contours, key=cv2.contourArea)

                u = c
                pts.extend([frame_count, 2])
                detected_frames += 1

                M = cv2.moments(u)
                if M["m00"] != 0:
                    px = abs(int(M["m10"] / M["m00"]))
                    py = abs(int(M["m01"] / M["m00"]))
                else:
                    px, py = 0, 0

                pts.extend([px, py])

                ((cx, cy), radius) = cv2.minEnclosingCircle(u)
                pts.append(int(radius))
                
                # 마커 검출 정보 저장 (시각화용)
                if create_visualization:
                    marker_detections[frame_count] = (int(cx), int(cy), int(radius))
            else:
                # 감지된 물체가 없는 경우
                pts.extend([frame_count, 3, 0, 0, 0])
        except Exception as e:
            logging.warning(f"Error processing frame {frame_count}: {e}")
            continue

    camera.release()

    # Process points
    k = list(pts)
    array_k = np.array(k)

    frame_no = array_k[0::5]
    timesteps = len(frame_no)
    frame_no2 = np.reshape(frame_no, (timesteps, 1))

    color = array_k[1::5]
    color2 = np.reshape(color, (timesteps, 1))

    x_value = array_k[2::5]
    x_value2 = np.reshape(x_value, (timesteps, 1))

    y_value = array_k[3::5]
    y_value2 = np.reshape(y_value, (timesteps, 1))

    radius2 = array_k[4::5]
    radius3 = np.reshape(radius2, (timesteps, 1))

    points = np.hstack([frame_no2, color2, x_value2, y_value2, radius3])

    # 프레임 레이트를 이용한 시간 간격 계산 (초 단위)
    time_interval = 1.0 / frame_rate

    # 초당 이동거리 계산을 위한 배열
    distance_g = np.array([])

    for i in range(timesteps - 1):
        if (points[i][1] != 3 and points[i + 1][1] != 3) and (points[i][1] == 2 and points[i + 1][1] == 2):
            a = points[i + 1][2] - points[i][2]
            b = points[i + 1][3] - points[i][3]
            rr = points[i][4]

            # 초당 이동거리로 계산
            delta_g = (np.sqrt((a * a) + (b * b))) / rr / time_interval

            distance_g = np.append(distance_g, delta_g)
        else:
            distance_g = np.append(distance_g, 0)

    # 초당 이동거리의 평균과 표준편차 계산
    threshold = 180

    mean_g = np.mean([ggg for ggg in distance_g if ggg < threshold])
    std_g = np.std([ggg for ggg in distance_g if ggg < threshold])
    x_test = np.array([[mean_g, std_g]])

    # Load training data
    x_train = np.loadtxt(x_train_path, delimiter=',')

    # Normalize
    np.random.seed(42)
    scaler = MinMaxScaler(feature_range=(0, 1))
    x_train_scaled = scaler.fit_transform(x_train)
    x_test_scaled = scaler.transform(x_test)

    # SVM model
    clf = svm.OneClassSVM(nu=0.1, kernel="rbf", gamma=0.1)
    clf.fit(x_train_scaled)

    y_pred_test = clf.predict(x_test_scaled)
    score = float(clf.decision_function(x_test_scaled)[0])
    # 점수(decision_function)가 0 이상이어야 합격
    # OneClassSVM에서 decision_function 값이 음수면 이상치로 판단됨
    passed = y_pred_test[0] == 1 and score >= 0

    # Generate detailed failure reason
    failure_reason = ""
    if not passed:
        reasons = []

        # Score-based reason
        if score < -0.5:
            reason1 = f"판단 점수가 매우 낮습니다 (점수: {score:.4f}, 기준: -0.5 이상). EGD 수행의 품질이 기준에 미치지 못합니다."
            reasons.append(reason1)
        elif score < 0:
            reason2 = f"판단 점수가 기준 미만입니다 (점수: {score:.4f}, 기준: 0 이상). EGD 수행이 모범 사례와 차이가 있습니다."
            reasons.append(reason2)

        # Mean G analysis
        if mean_g < 0.1:
            reason3 = f"평균 이동 거리(Mean G)가 너무 작습니다 ({mean_g:.4f}). 스코프 조작이 충분하지 않았습니다."
            reasons.append(reason3)
        elif mean_g > 3.0:
            reason4 = f"평균 이동 거리(Mean G)가 너무 큽니다 ({mean_g:.4f}). 스코프 조작이 과도하거나 불안정합니다."
            reasons.append(reason4)

        # Std G analysis
        if std_g < 0.1:
            reason5 = f"이동 거리 표준편차(Std G)가 너무 작습니다 ({std_g:.4f}). 스코프 조작의 일관성이 부족합니다."
            reasons.append(reason5)
        elif std_g > 2.0:
            reason6 = f"이동 거리 표준편차(Std G)가 너무 큽니다 ({std_g:.4f}). 스코프 조작이 불규칙하고 불안정합니다."
            reasons.append(reason6)

        # Detection rate analysis
        detection_rate = (detected_frames / frame_count) * 100 if frame_count > 0 else 0
        if detection_rate < 30:
            reason7 = f"녹색 마커 검출률이 낮습니다 ({detection_rate:.1f}%). 스코프 위치가 적절하지 않았거나 카메라 각도에 문제가 있을 수 있습니다."
            reasons.append(reason7)

        if len(reasons) == 0:
            failure_reason = f"판단 점수가 기준 미만입니다 (점수: {score:.4f})."
        else:
            failure_reason = "\n".join(reasons)

        detail_msg = f"\n\n상세 분석 결과:\n- 판단 점수: {score:.4f}\n- 평균 이동 거리(Mean G): {mean_g:.4f}\n- 이동 거리 표준편차(Std G): {std_g:.4f}\n- 검출된 프레임 수: {detected_frames}/{frame_count:.0f} ({detection_rate:.1f}%)"
        failure_reason += detail_msg

    if passed:
        message = "EGD 수행이 적절하게 진행되어 EMT 과정에서 합격하셨습니다. 수고하셨습니다."
    else:
        message = "EGD 수행이 적절하게 진행되지 못해 불합격입니다.\n\n불합격 사유:\n" + failure_reason

    result = {
        "passed": bool(passed),
        "score": float(score),
        "duration": float(duration),
        "meanG": float(mean_g),
        "stdG": float(std_g),
        "message": message,
        "failureReason": failure_reason if not passed else None,
        "detectedFrames": int(detected_frames),
        "totalFrames": int(frame_count),
        "visualizationUrls": []  # 기본값으로 빈 배열 설정
    }
    
    # 마커 검출 시각화 이미지 생성 (1초에 3프레임 샘플링)
    visualization_urls = []
    if create_visualization:
        if not bucket_name:
            logging.warning("Cannot create visualization: bucket_name is missing")
            result["visualizationUrls"] = []
        elif not visualization_base_path:
            logging.warning("Cannot create visualization: visualization_base_path is missing")
            result["visualizationUrls"] = []
        elif len(marker_detections) == 0:
            logging.warning("Cannot create visualization: no marker detections found")
            result["visualizationUrls"] = []
        else:
            try:
                # 1초에 3프레임 샘플링: frame_rate가 30fps라면 10프레임마다 1프레임
                sample_interval = max(1, int(frame_rate / 3))  # 1초에 3프레임
                logging.info(f"Creating visualization: sample_interval={sample_interval}, total_frames={frame_count}, detected_frames={len(marker_detections)}, bucket_name={bucket_name}, visualization_base_path={visualization_base_path}")
                
                # 동영상을 다시 읽어서 샘플링된 프레임에 마커 표시
                camera2 = cv2.VideoCapture(video_path)
                if not camera2.isOpened():
                    logging.error(f"Failed to open video for visualization: {video_path}")
                    result["visualizationUrls"] = []
                else:
                    frame_idx = 0
                    sample_count = 0
                    
                    while True:
                        ret, frame = camera2.read()
                        if not ret:
                            break
                        
                        frame_idx += 1
                        
                        # 샘플링: 1초에 3프레임
                        if frame_idx % sample_interval == 0:
                            # 마커가 검출된 프레임인지 확인
                            if frame_idx in marker_detections:
                                cx, cy, radius = marker_detections[frame_idx]
                                # 50픽셀 빨간색 원 그리기
                                cv2.circle(frame, (cx, cy), 50, (0, 0, 255), 2)  # BGR 형식: 빨간색
                                # 마커 중심점도 표시
                                cv2.circle(frame, (cx, cy), 3, (0, 0, 255), -1)
                            
                            # 프레임 번호와 시간 정보 추가
                            time_sec = frame_idx / frame_rate
                            minutes = int(time_sec // 60)
                            seconds = int(time_sec % 60)
                            time_text = f"Frame: {frame_idx} | Time: {minutes:02d}:{seconds:02d}"
                            cv2.putText(frame, time_text, (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
                            
                            # 마커 검출 여부 표시
                            if frame_idx in marker_detections:
                                cv2.putText(frame, "Marker Detected", (10, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
                            
                            # 이미지로 변환 (JPEG)
                            _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
                            image_data = buffer.tobytes()
                            
                            # Firebase Storage에 업로드
                            image_filename = f"{visualization_base_path}/frame_{frame_idx:06d}.jpg"
                            try:
                                image_url = upload_to_storage(bucket_name, image_filename, image_data, 'image/jpeg')
                                visualization_urls.append({
                                    "frame": frame_idx,
                                    "time": time_sec,
                                    "url": image_url,
                                    "hasMarker": frame_idx in marker_detections
                                })
                                sample_count += 1
                            except Exception as e:
                                logging.warning(f"Failed to upload visualization frame {frame_idx}: {e}", exc_info=True)
                    
                    camera2.release()
                    result["visualizationUrls"] = visualization_urls
                    logging.info(f"Created {len(visualization_urls)} visualization frames (uploaded {sample_count} frames)")
            except Exception as e:
                logging.error(f"Failed to create visualization: {e}", exc_info=True)
                result["visualizationUrls"] = []
    else:
        logging.info("Visualization creation is disabled")
        result["visualizationUrls"] = []

    return result


@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    from local_roll_evaluation import emt_policy
    from local_turn_evaluation import emtl_policy
    return jsonify({"status": "healthy", "emtPolicy": emt_policy(), "emtlPolicy": emtl_policy()}), 200


@app.route('/analyze-emtl', methods=['POST'])
def analyze_emtl():
    """Analyze EMT-L movement from a Firebase Storage video."""
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not data:
            return jsonify({"error": "No JSON data received"}), 400

        bucket_name = data.get("bucketName")
        video_path = data.get("videoPath")
        if not isinstance(bucket_name, str) or not bucket_name or not isinstance(video_path, str) or not video_path:
            return jsonify({"error": "Missing required fields: bucketName, videoPath"}), 400
        target_error = _validate_storage_target(bucket_name, video_path)
        if target_error is not None:
            return jsonify({"error": target_error[0]}), target_error[1]

        with tempfile.TemporaryDirectory() as temp_dir:
            local_video_path = _safe_temp_video_path(temp_dir, video_path)
            try:
                download_from_storage(bucket_name, video_path, local_video_path)
            except ValueError as error:
                logging.info("[EMT-L] Storage validation error: %s", error)
                return jsonify({"error": str(error)}), 400
            except Exception as error:
                logging.error("[EMT-L] Error downloading video: %s", error, exc_info=True)
                return jsonify({"error": f"Failed to download video: {error}"}), 500

            if data.get("isAdmin") is not True:
                camera = cv2.VideoCapture(local_video_path)
                try:
                    fps = camera.get(cv2.CAP_PROP_FPS)
                    frames = camera.get(cv2.CAP_PROP_FRAME_COUNT)
                    if not camera.isOpened() or not math.isfinite(fps) or fps <= 0 or frames < 2:
                        raise ValueError("읽을 수 있는 영상이 아닙니다. FPS와 프레임 수를 확인하세요.")
                    duration = frames / fps
                finally:
                    camera.release()
                if not (190 <= duration <= 210):
                    minutes, seconds = divmod(int(duration), 60)
                    raise ValueError(
                        f"동영상의 길이가 3분10초에서 3분30초를 벗어납니다. 현재: {minutes}분 {seconds}초"
                    )

            from local_turn_evaluation import DEFAULT_MAX_RATE, analyze_video as evaluate_turn_frequency
            workers = _tracking_workers()
            result = evaluate_turn_frequency(local_video_path, cutoff=DEFAULT_MAX_RATE, parallel_workers=workers)

        # Keep the existing result shape for AIO-GI web submissions and reports.
        response = {
            **result,
            "meanG": 0.0,
            "stdG": 0.0,
            "preprocessMode": "viewport_normalized",
            "viewportConfidence": None,
            "viewportSource": "detected_mask",
            "visualizationUrls": [],
        }
        logging.info("[EMT-L] 50-degree turns/100px=%.6f, passed=%s",
                     result["turn50Per100Px"], result["passed"])
        return jsonify(response), 200

    except ValueError as error:
        logging.info("[EMT-L] Validation error: %s", error)
        return jsonify({"error": str(error)}), 400
    except Exception as error:
        logging.error("[EMT-L] Analysis failed: %s", error, exc_info=True)
        return jsonify({"error": f"EMT-L analysis failed: {error}"}), 500


@app.route('/analyze', methods=['POST'])
def analyze():
    """Apply the frozen EMT roll-P95 profile to a Firebase Storage video."""
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not data:
            return jsonify({"error": "No JSON data received"}), 400

        bucket_name = data.get("bucketName")
        video_path = data.get("videoPath")
        if not isinstance(bucket_name, str) or not bucket_name or not isinstance(video_path, str) or not video_path:
            return jsonify({"error": "Missing required fields: bucketName, videoPath"}), 400
        target_error = _validate_storage_target(bucket_name, video_path)
        if target_error is not None:
            return jsonify({"error": target_error[0]}), target_error[1]

        with tempfile.TemporaryDirectory() as temp_dir:
            local_video_path = _safe_temp_video_path(temp_dir, video_path)
            try:
                download_from_storage(bucket_name, video_path, local_video_path)
            except ValueError as error:
                logging.info("[EMT] Storage validation error: %s", error)
                return jsonify({"error": str(error)}), 400
            except Exception as error:
                logging.error("[EMT] Error downloading video: %s", error, exc_info=True)
                return jsonify({"error": f"Failed to download video: {error}"}), 500

            if data.get("isAdmin") is not True:
                camera = cv2.VideoCapture(local_video_path)
                try:
                    fps = camera.get(cv2.CAP_PROP_FPS)
                    frames = camera.get(cv2.CAP_PROP_FRAME_COUNT)
                    if (not camera.isOpened() or not math.isfinite(fps) or fps <= 0
                            or not math.isfinite(frames) or frames < 2):
                        raise ValueError("읽을 수 있는 영상이 아닙니다. FPS와 프레임 수를 확인하세요.")
                    duration = frames / fps
                finally:
                    camera.release()
                if not (300 <= duration <= 330):
                    minutes, seconds = divmod(int(duration), 60)
                    raise ValueError(
                        f"동영상의 길이가 5분에서 5분30초를 벗어납니다. 현재: {minutes}분 {seconds}초"
                    )

            from local_roll_evaluation import DEFAULT_MIN_ROLL_P95, analyze_video as evaluate_roll_p95
            # CSV/SVM, caller cutoffs and legacy version/visualization arguments do not alter this profile.
            result = evaluate_roll_p95(local_video_path, cutoff=DEFAULT_MIN_ROLL_P95)

        # Legacy G features are intentionally absent: they are not the new grading metric.
        response = {**result, "visualizationUrls": []}
        logging.info("[EMT] image-roll speed P95=%.8f deg/s, passed=%s",
                     result["rollAbsRateP95"], result["passed"])
        return jsonify(response), 200

    except ValueError as error:
        logging.info("[EMT] Validation error: %s", error)
        return jsonify({"error": str(error)}), 400
    except Exception as error:
        logging.error("[EMT] Analysis failed: %s", error, exc_info=True)
        return jsonify({"error": f"EMT analysis failed: {error}"}), 500


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 8080))
    app.run(host='0.0.0.0', port=port, debug=False)
