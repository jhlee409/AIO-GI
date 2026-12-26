# Use Python 3.11 slim image
FROM python:3.11-slim

# Install system dependencies for OpenCV
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy requirements first for better caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY app.py .
COPY emt_l_analysis.py .
COPY local_roll_evaluation.py local_turn_evaluation.py tracking_blocks.py behavior_review.py marker_detection.py marker_distance.py timeline_adapter.py analyze_motion_shape.py shape_temporal.py path_geometry_trial.py turn_threshold_trial.py ./

# Expose port
EXPOSE 8080

# Use gunicorn to run the Flask app (single worker matches Cloud Run --concurrency 1 and avoids idle RAM overhead)
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "--workers", "1", "--timeout", "600", "app:app"]

