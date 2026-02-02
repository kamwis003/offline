"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Trash2, Pencil, Check, X, Clock, Loader2, CheckCircle2, XCircle, AlertCircle, Globe } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";

const API_URL = "http://localhost:8000";

type Sentence = {
  text: string;
  start: number;
  end: number;
};

type TranscriptionStatus = "waiting" | "processing" | "completed" | "error";

type SavedVideo = {
  id: string;
  filename: string;
  timestamp: string;
  segments: Sentence[];
  video_path?: string;
  status?: TranscriptionStatus;
  error_message?: string;
  source_language?: string;
  target_language?: string;
};

const STATUS_CONFIG = {
  waiting: {
    label: "Oczekiwanie",
    icon: Clock,
    color: "bg-gray-500",
    variant: "secondary" as const,
  },
  processing: {
    label: "Przetwarzanie",
    icon: Loader2,
    color: "bg-blue-500",
    variant: "default" as const,
  },
  completed: {
    label: "Przetłumaczony",
    icon: CheckCircle2,
    color: "bg-green-500",
    variant: "default" as const,
  },
  error: {
    label: "Błąd",
    icon: XCircle,
    color: "bg-red-500",
    variant: "destructive" as const,
  },
};

const LANGUAGES = [
  { code: "pl", name: "Polski", flag: "🇵🇱" },
  { code: "en", name: "English", flag: "🇬🇧" },
  { code: "ua", name: "Українська", flag: "🇺🇦" },
];

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const refreshIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const [sentences, setSentences] = useState<Sentence[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [savedVideos, setSavedVideos] = useState<SavedVideo[]>([]);
  const [currentVideoId, setCurrentVideoId] = useState<string>("");
  const [currentVideoName, setCurrentVideoName] = useState<string>("");
  const [localVideoUrl, setLocalVideoUrl] = useState<string>("");
  const [editingId, setEditingId] = useState<string>("");
  const [editingName, setEditingName] = useState<string>("");
  const [sourceLanguage, setSourceLanguage] = useState<string>("pl");
  const [targetLanguage, setTargetLanguage] = useState<string>("pl");

  const fetchSavedVideos = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/transcriptions`);
      const data = await res.json();
      setSavedVideos(data.transcriptions || []);
    } catch (error) {
      console.error("❌ Error fetching saved videos:", error);
    }
  }, []);

  useEffect(() => {
    fetchSavedVideos();
  }, [fetchSavedVideos]);

  useEffect(() => {
    const hasProcessing = savedVideos.some(
      (v) => v.status === "processing" || v.status === "waiting"
    );

    if (refreshIntervalRef.current) {
      clearInterval(refreshIntervalRef.current);
      refreshIntervalRef.current = null;
    }

    if (hasProcessing) {
      refreshIntervalRef.current = setInterval(() => {
        fetchSavedVideos();
      }, 3000);
    }

    return () => {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
      }
    };
  }, [savedVideos, fetchSavedVideos]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
    };

    video.addEventListener("timeupdate", handleTimeUpdate);
    return () => {
      video.removeEventListener("timeupdate", handleTimeUpdate);
    };
  }, []);

  const getCurrentSubtitle = () => {
    return sentences.find(
      (s) => currentTime >= s.start && currentTime <= s.end
    );
  };

  const transcribe = async () => {
    if (!fileInputRef.current?.files?.[0]) return;

    setLoading(true);

    const file = fileInputRef.current.files[0];
    console.log("🎬 Starting transcription for:", file.name);
    console.log("🌍 Languages:", sourceLanguage, "→", targetLanguage);
    
    const form = new FormData();
    form.append("file", file);
    form.append("source_language", sourceLanguage);
    form.append("target_language", targetLanguage);

    try {
      const res = await fetch(`${API_URL}/transcribe/file`, {
        method: "POST",
        body: form,
      });

      const data = await res.json();
      console.log("✅ Response:", data);
      
      setTimeout(() => {
        fetchSavedVideos();
      }, 1000);
      
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      
      if (localVideoUrl) {
        URL.revokeObjectURL(localVideoUrl);
      }
      setLocalVideoUrl("");
      setCurrentVideoName("");
      setSentences([]);
      
      if (videoRef.current) {
        videoRef.current.src = "";
      }
      
    } catch (error) {
      console.error("❌ Error starting transcription:", error);
      alert("Wystąpił błąd podczas rozpoczynania transkrypcji");
    } finally {
      setLoading(false);
    }
  };

  const loadSavedVideo = (video: SavedVideo) => {
    const videoStatus = video.status || "completed";
    
    if (videoStatus !== "completed") {
      if (videoStatus === "error") {
        alert(`Ten film ma status błędu: ${video.error_message || "Nieznany błąd"}`);
      } else {
        alert("Ten film jest jeszcze przetwarzany. Poczekaj chwilę.");
      }
      return;
    }
    
    setSentences(video.segments);
    setCurrentVideoId(video.id);
    setCurrentVideoName(video.filename);
    setLocalVideoUrl("");
    
    if (videoRef.current) {
      videoRef.current.src = `${API_URL}/video/${video.id}`;
      videoRef.current.load();
    }
  };

  const startEditing = (video: SavedVideo, event: React.MouseEvent) => {
    event.stopPropagation();
    setEditingId(video.id);
    setEditingName(video.filename);
  };

  const cancelEditing = (event: React.MouseEvent) => {
    event.stopPropagation();
    setEditingId("");
    setEditingName("");
  };

  const saveRename = async (videoId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    
    if (!editingName.trim()) {
      alert("Nazwa nie może być pusta!");
      return;
    }

    try {
      const res = await fetch(`${API_URL}/transcriptions/${videoId}/rename`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          new_filename: editingName,
        }),
      });

      const data = await res.json();
      
      if (data.success) {
        if (videoId === currentVideoId) {
          setCurrentVideoName(editingName);
        }
        
        setEditingId("");
        setEditingName("");
        await fetchSavedVideos();
      }
    } catch (error) {
      console.error("❌ Error renaming video:", error);
    }
  };

  const deleteVideo = async (videoId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    
    if (!confirm("Czy na pewno chcesz usunąć ten film?")) return;
    
    try {
      await fetch(`${API_URL}/transcriptions/${videoId}`, {
        method: "DELETE",
      });
      
      if (videoId === currentVideoId) {
        setSentences([]);
        setCurrentVideoId("");
        setCurrentVideoName("");
        setLocalVideoUrl("");
        if (videoRef.current) {
          videoRef.current.src = "";
        }
      }
      
      await fetchSavedVideos();
    } catch (error) {
      console.error("❌ Error deleting video:", error);
    }
  };

  const formatTime = (sec: number) => {
    const s = Math.floor(sec % 60);
    const m = Math.floor(sec / 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const formatDate = (timestamp: string) => {
    return new Date(timestamp).toLocaleString("pl-PL", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getLanguageName = (code?: string) => {
    const lang = LANGUAGES.find(l => l.code === code);
    return lang ? `${lang.flag} ${lang.name}` : code;
  };

  const currentSubtitle = getCurrentSubtitle();
  const processingCount = savedVideos.filter(v => 
    v.status === "waiting" || v.status === "processing"
  ).length;

  return (
    <main className="h-screen p-4 grid grid-cols-3 gap-4">
      {/* VIDEO */}
      <div className="col-span-2 flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>
              {currentVideoName ? currentVideoName : "Plik wideo"}
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="relative">
              <video ref={videoRef} controls className="w-full bg-black rounded" />

              {currentSubtitle && (
                <div className="absolute bottom-16 left-0 right-0 flex justify-center px-4 pointer-events-none">
                  <div className="bg-black/80 text-white px-4 py-3 rounded text-center max-w-3xl">
                    <div className="text-lg font-semibold mb-2">
                      {currentSubtitle.text}
                    </div>
                    <div className="text-sm opacity-70 border-t border-white/30 pt-2">
                      @@@Materiał do wyłącznego użytkowania dla: Imie i Nazwisko@@@
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sekcja transkrypcji */}
            <div className="border-t pt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="source-lang" className="flex items-center gap-2">
                    <Globe className="h-4 w-4" />
                    Język video
                  </Label>
                  <Select value={sourceLanguage} onValueChange={setSourceLanguage}>
                    <SelectTrigger id="source-lang">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LANGUAGES.map((lang) => (
                        <SelectItem key={lang.code} value={lang.code}>
                          {lang.flag} {lang.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="target-lang" className="flex items-center gap-2">
                    <Globe className="h-4 w-4" />
                    Tłumaczenie na
                  </Label>
                  <Select value={targetLanguage} onValueChange={setTargetLanguage}>
                    <SelectTrigger id="target-lang">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LANGUAGES.map((lang) => (
                        <SelectItem key={lang.code} value={lang.code}>
                          {lang.flag} {lang.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*"
                  className="flex-1"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && videoRef.current) {
                      if (localVideoUrl) {
                        URL.revokeObjectURL(localVideoUrl);
                      }
                      
                      const newUrl = URL.createObjectURL(file);
                      videoRef.current.src = newUrl;
                      setLocalVideoUrl(newUrl);
                      setCurrentVideoName(file.name);
                      setCurrentVideoId("");
                      setSentences([]);
                    }
                  }}
                />
                <Button onClick={transcribe} disabled={loading || !fileInputRef.current?.files?.[0]}>
                  {loading ? "Wysyłanie..." : "Transkrybuj"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* LISTA ZAPISANYCH FILMÓW */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Przetłumaczone filmy ({savedVideos.length})
              {processingCount > 0 && (
                <Badge variant="secondary" className="ml-2">
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                  {processingCount} w trakcie
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-48">
              <div className="space-y-2">
                {savedVideos.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    Brak zapisanych transkrypcji
                  </p>
                ) : (
                  savedVideos.map((video) => {
                    const videoStatus = video.status || "completed";
                    const statusConfig = STATUS_CONFIG[videoStatus];
                    const StatusIcon = statusConfig.icon;
                    
                    return (
                      <div
                        key={video.id}
                        onClick={() => editingId !== video.id && loadSavedVideo(video)}
                        className={`p-3 rounded border cursor-pointer transition-all hover:bg-accent hover:border-primary ${
                          currentVideoId === video.id
                            ? "bg-accent border-primary"
                            : "bg-card"
                        }`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex-1 min-w-0">
                            {editingId === video.id ? (
                              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <Input
                                  value={editingName}
                                  onChange={(e) => setEditingName(e.target.value)}
                                  className="h-7 text-sm"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      saveRename(video.id, e as any);
                                    } else if (e.key === "Escape") {
                                      cancelEditing(e as any);
                                    }
                                  }}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 flex-shrink-0"
                                  onClick={(e) => saveRename(video.id, e)}
                                >
                                  <Check className="h-4 w-4 text-green-600" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 flex-shrink-0"
                                  onClick={cancelEditing}
                                >
                                  <X className="h-4 w-4 text-red-600" />
                                </Button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2 mb-1">
                                  <p className="font-medium text-sm truncate flex-1">
                                    {video.filename}
                                  </p>
                                  <Badge variant={statusConfig.variant} className="flex items-center gap-1">
                                    <StatusIcon className={`h-3 w-3 ${videoStatus === 'processing' ? 'animate-spin' : ''}`} />
                                    <span className="text-xs">{statusConfig.label}</span>
                                  </Badge>
                                </div>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                  <span>{formatDate(video.timestamp)}</span>
                                  <span>•</span>
                                  <span>{video.segments.length} segmentów</span>
                                  {video.source_language && video.target_language && (
                                    <>
                                      <span>•</span>
                                      <span className="flex items-center gap-1">
                                        {getLanguageName(video.source_language)} → {getLanguageName(video.target_language)}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {videoStatus === "error" && video.error_message && (
                                  <div className="flex items-start gap-1 mt-1 text-xs text-red-600">
                                    <AlertCircle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                                    <span className="line-clamp-2">{video.error_message}</span>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                          {editingId !== video.id && (
                            <div className="flex gap-1 flex-shrink-0">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={(e) => startEditing(video, e)}
                                disabled={videoStatus === "processing" || videoStatus === "waiting"}
                              >
                                <Pencil className="h-4 w-4 text-blue-600" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={(e) => deleteVideo(video.id, e)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      {/* TRANSCRIPTION */}
      <Card>
        <CardHeader>
          <CardTitle>Transkrypcja</CardTitle>
        </CardHeader>

        <CardContent className="space-y-2 text-sm overflow-auto max-h-[80vh]">
          {sentences.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              Wybierz film i rozpocznij transkrypcję
            </p>
          ) : (
            sentences.map((s, i) => (
              <div
                key={i}
                className={`p-2 rounded transition-colors cursor-pointer ${
                  currentSubtitle?.text === s.text
                    ? "bg-primary/20 border-2 border-primary"
                    : "bg-muted"
                }`}
                onClick={() => {
                  if (videoRef.current) {
                    videoRef.current.currentTime = s.start;
                  }
                }}
              >
                <div className="text-xs text-muted-foreground">
                  {formatTime(s.start)} → {formatTime(s.end)}
                </div>
                <div>{s.text}</div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}