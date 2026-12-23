FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 build-essential cmake && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# CPU builds. torch and fairseq2 versions must match each other.
RUN pip install --no-cache-dir torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir fairseq2==0.6 --extra-index-url https://fair.pkg.atmeta.com/fairseq2/whl/pt2.8.0/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt --extra-index-url https://fair.pkg.atmeta.com/fairseq2/whl/pt2.8.0/cpu
COPY app.py .
COPY eval ./eval
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
