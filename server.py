from fastapi import FastAPI, UploadFile, File, BackgroundTasks, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from faster_whisper import WhisperModel
from pydantic import BaseModel
import tempfile
import subprocess
import os
import json
from datetime import datetime
from typing import List, Optional
import uuid
import shutil
from enum import Enum

# ---------- FastAPI ----------
app = FastAPI(title="Video Transcription API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- Whisper ----------
print("Loading Whisper model...")
asr = WhisperModel(
    "small",
    device="cpu",        # jeśli masz GPU → "cuda"
    compute_type="int8"  # cuda → "float16"
)
print("Whisper ready")

# ---------- Storage ----------
TRANSCRIPTIONS_FILE = "transcriptions.json"
VIDEOS_DIR = "saved_videos"

# Utwórz folder na wideo jeśli nie istnieje
os.makedirs(VIDEOS_DIR, exist_ok=True)

# ---------- Status Enum ----------
class TranscriptionStatus(str, Enum):
    WAITING = "waiting"
    PROCESSING = "processing"
    COMPLETED = "completed"
    ERROR = "error"

# ---------- Language Mapping ----------
LANGUAGE_CODES = {
    "pl": "pl",
    "en": "en",
    "ua": "uk"  # Whisper używa "uk" dla ukraińskiego
}

def load_transcriptions():
    if os.path.exists(TRANSCRIPTIONS_FILE):
        try:
            with open(TRANSCRIPTIONS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data
        except Exception as e:
            print(f"❌ Error loading transcriptions: {e}")
            return []
    return []

def save_transcriptions(transcriptions):
    try:
        with open(TRANSCRIPTIONS_FILE, "w", encoding="utf-8") as f:
            json.dump(transcriptions, f, ensure_ascii=False, indent=2)
    except Exception as e:
        print(f"❌ Error saving transcriptions: {e}")

def update_transcription_status(video_id: str, status: TranscriptionStatus, segments: List[dict] = None, error_message: Optional[str] = None):
    transcriptions = load_transcriptions()
    for t in transcriptions:
        if t["id"] == video_id:
            t["status"] = status
            if segments is not None:
                t["segments"] = segments
            if error_message:
                t["error_message"] = error_message
            save_transcriptions(transcriptions)
            print(f"📝 Updated {video_id} to status: {status}")
            break

# ---------- Background Task ----------
def process_transcription(video_id: str, video_path: str, source_lang: str, target_lang: str):
    """Funkcja przetwarzająca transkrypcję w tle"""
    audio_fd, audio_path = tempfile.mkstemp(suffix=".wav")
    os.close(audio_fd)
    
    try:
        # Zmień status na "processing"
        update_transcription_status(video_id, TranscriptionStatus.PROCESSING)
        
        print(f"🎵 Extracting audio for {video_id}...")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i", video_path,
                "-ac", "1",
                "-ar", "16000",
                audio_path,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        # Użyj kodu języka Whisper
        whisper_lang = LANGUAGE_CODES.get(source_lang, "pl")
        print(f"🎤 Transcribing {video_id} from {source_lang} (whisper: {whisper_lang})...")
        
        segments, _ = asr.transcribe(
            audio_path,
            language=whisper_lang,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            beam_size=5,
            word_timestamps=False
        )

        result = []
        for seg in segments:
            text = seg.text.strip()
            if not text:
                continue
            result.append({
                "text": text,
                "start": round(seg.start, 2),
                "end": round(seg.end, 2),
            })

        print(f"✅ Found {len(result)} segments for {video_id}")

        # TODO: Tutaj można dodać tłumaczenie jeśli source_lang != target_lang
        # Na razie tylko transkrybujemy w języku źródłowym
        if source_lang != target_lang:
            print(f"ℹ️  Translation from {source_lang} to {target_lang} not implemented yet")

        # Zaktualizuj ze statusem "completed"
        update_transcription_status(video_id, TranscriptionStatus.COMPLETED, segments=result)
        
    except Exception as e:
        error_msg = str(e)
        print(f"❌ Error during transcription of {video_id}: {error_msg}")
        update_transcription_status(video_id, TranscriptionStatus.ERROR, error_message=error_msg)
        
    finally:
        if os.path.exists(audio_path):
            os.remove(audio_path)

# ---------- Models ----------
class Segment(BaseModel):
    text: str
    start: float
    end: float

class RenameRequest(BaseModel):
    new_filename: str

# ---------- Endpoints ----------
@app.post("/transcribe/file")
async def transcribe_file(
    file: UploadFile = File(...),
    source_language: str = Form(...),
    target_language: str = Form(...),
    background_tasks: BackgroundTasks = None
):
    print(f"📹 Received video: {file.filename}")
    print(f"🌍 Languages: {source_language} → {target_language}")
    
    # Generuj unikalne ID dla tego wideo
    video_id = str(uuid.uuid4())
    print(f"🆔 Generated ID: {video_id}")
    
    # Zapisz wideo tymczasowo
    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp4") as video_file:
        temp_video_path = video_file.name
        video_file.write(await file.read())

    # Zapisz wideo na stałe
    saved_video_path = os.path.join(VIDEOS_DIR, f"{video_id}.mp4")
    shutil.copy2(temp_video_path, saved_video_path)
    os.remove(temp_video_path)
    print(f"💾 Video saved to: {saved_video_path}")

    # Utwórz wpis ze statusem "waiting"
    transcriptions = load_transcriptions()
    new_transcription = {
        "id": video_id,
        "filename": file.filename,
        "timestamp": datetime.now().isoformat(),
        "video_path": saved_video_path,
        "status": TranscriptionStatus.WAITING,
        "source_language": source_language,
        "target_language": target_language,
        "segments": []
    }
    transcriptions.append(new_transcription)
    save_transcriptions(transcriptions)
    print(f"✅ Created transcription entry with status: waiting")

    # Uruchom transkrypcję w tle
    background_tasks.add_task(process_transcription, video_id, saved_video_path, source_language, target_language)
    
    # Zwróć natychmiast video_id
    return {
        "video_id": video_id,
        "status": TranscriptionStatus.WAITING,
        "message": "Transkrypcja rozpoczęta w tle"
    }

@app.get("/transcriptions")
async def get_transcriptions():
    transcriptions = load_transcriptions()
    # Sortuj od najnowszych
    transcriptions.sort(key=lambda x: x["timestamp"], reverse=True)
    return {"transcriptions": transcriptions}

@app.get("/transcriptions/{video_id}")
async def get_transcription(video_id: str):
    """Pobierz pojedynczą transkrypcję"""
    transcriptions = load_transcriptions()
    for t in transcriptions:
        if t["id"] == video_id:
            return t
    return {"error": "Not found"}, 404

@app.get("/video/{video_id}")
async def get_video(video_id: str):
    video_path = os.path.join(VIDEOS_DIR, f"{video_id}.mp4")
    if not os.path.exists(video_path):
        print(f"❌ Video not found: {video_id}")
        return {"error": "Video not found"}, 404
    print(f"📹 Serving video: {video_id}")
    return FileResponse(video_path, media_type="video/mp4")

@app.patch("/transcriptions/{transcription_id}/rename")
async def rename_transcription(transcription_id: str, request: RenameRequest):
    print(f"✏️  Renaming transcription: {transcription_id} to {request.new_filename}")
    transcriptions = load_transcriptions()
    
    for t in transcriptions:
        if t["id"] == transcription_id:
            t["filename"] = request.new_filename
            save_transcriptions(transcriptions)
            print(f"✅ Renamed successfully!")
            return {"success": True, "filename": request.new_filename}
    
    print(f"❌ Transcription not found: {transcription_id}")
    return {"error": "Transcription not found"}, 404

@app.delete("/transcriptions/{transcription_id}")
async def delete_transcription(transcription_id: str):
    print(f"🗑️  Deleting transcription: {transcription_id}")
    transcriptions = load_transcriptions()
    
    # Znajdź i usuń plik wideo
    for t in transcriptions:
        if t["id"] == transcription_id:
            video_path = os.path.join(VIDEOS_DIR, f"{transcription_id}.mp4")
            if os.path.exists(video_path):
                os.remove(video_path)
                print(f"✅ Video file deleted: {video_path}")
            break
    
    initial_count = len(transcriptions)
    transcriptions = [t for t in transcriptions if t["id"] != transcription_id]
    save_transcriptions(transcriptions)
    print(f"✅ Deleted! {initial_count} -> {len(transcriptions)} transcriptions")
    return {"success": True}