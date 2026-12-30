const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,x-device-id",
  "access-control-expose-headers": "x-holika-job-id"
};
const reply = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const plans = [
  { id: "free", name: "Freemium", price: 0, period: "month" },
  { id: "premium", name: "Premium", price: 7.99, period: "month" },
  { id: "ultimate", name: "Ultimate", price: 14.99, period: "month" }
];
const validStyles = new Set(["pop","rock","jazz","r&b","edm","ambient","folk","latin","k-pop","j-pop","house","gospel","lo-fi"]);
const terminal = new Set(["succeeded","failed","timeouted","cancelled"]);

function getDeviceId(request) {
  const id = request.headers.get("x-device-id") || "";
  return /^[a-zA-Z0-9_-]{16,80}$/.test(id) ? id : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === "/health" && request.method === "GET") {
      try {
        const row = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='generation_jobs'").first();
        return reply({ app: "HOLIKA", status: row ? "ok" : "database_not_ready", database: !!row, generationProvider: !!env.MUREKA_API_KEY, provider: "Mureka" });
      } catch { return reply({ app: "HOLIKA", status: "database_error" }, 503); }
    }

    if (url.pathname === "/api/tts/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json", message: "Le corps doit être un JSON valide." }, 400); }
      const payload = {};
      if (typeof input.text !== "string" || !input.text.trim()) return reply({ error: "text_required", message: "Le texte à synthétiser est obligatoire." }, 400);
      payload.text = input.text;
      if (input.voice !== undefined && input.voice !== null && String(input.voice).trim()) payload.voice = String(input.voice).trim();
      if (input.voice_id !== undefined && input.voice_id !== null && String(input.voice_id).trim()) payload.voice_id = String(input.voice_id).trim();
      if (!payload.voice && !payload.voice_id) return reply({ error: "voice_required", message: "Fournis voice ou voice_id." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/tts/generate", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_tts_failed", message: data?.error?.message || data?.message || "Mureka a refusé la synthèse vocale.", detail: data }, 502);
        return reply({ status: "generated", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "tts_request_failed", message: "Impossible de joindre Mureka pour générer la voix." }, 502);
      }
    }

    if (url.pathname === "/api/tts/podcast" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json", message: "Le corps doit être un JSON valide." }, 400); }
      if (!Array.isArray(input.conversations) || input.conversations.length === 0) return reply({ error: "conversations_required", message: "Ajoute au moins une réplique dans conversations." }, 400);
      for (let i = 0; i < input.conversations.length; i++) {
        const item = input.conversations[i];
        if (!item || typeof item.text !== "string" || !item.text.trim() || typeof item.voice !== "string" || !item.voice.trim()) {
          return reply({ error: "invalid_conversation", message: "Chaque réplique doit contenir text et voice non vides.", index: i }, 400);
        }
      }
      try {
        const response = await fetch("https://api.mureka.ai/v1/tts/podcast", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ conversations: input.conversations })
        });
        const raw = await response.text();
        let data;
        try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }
        if (!response.ok) return reply({ error: "mureka_podcast_failed", message: data?.error?.message || data?.message || "Mureka a refusé la génération du podcast.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "podcast_request_failed", message: "Impossible de joindre Mureka pour générer le podcast." }, 502);
      }
    }

    if (url.pathname === "/api/account/billing" && request.method === "GET") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      try {
        const response = await fetch("https://api.mureka.ai/v1/account/billing", {
          method: "GET",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_billing_failed", message: data?.error?.message || data?.message || "Impossible de récupérer la facturation Mureka.", detail: data }, 502);
        return reply({ status: "ok", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "billing_request_failed", message: "Impossible de joindre Mureka pour récupérer la facturation." }, 502);
      }
    }

    if (url.pathname === "/api/plans" && request.method === "GET") {
      return reply({ currency: "CAD", plans, activePayments: false, activeGeneration: !!env.MUREKA_API_KEY, provider: "Mureka" });
    }

    if (url.pathname === "/api/reference/upload" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      try {
        const incoming = await request.formData();
        const file = incoming.get("file");
        if (!(file instanceof File)) return reply({ error: "file_required", message: "Sélectionne un fichier MP3 ou M4A." }, 400);
        if (file.size > 10 * 1024 * 1024) return reply({ error: "file_too_large", message: "Le fichier ne doit pas dépasser 10 Mo." }, 413);
        const name = String(file.name || "").toLowerCase();
        if (!/\.(mp3|m4a)$/.test(name)) return reply({ error: "unsupported_file", message: "Formats acceptés : MP3 et M4A." }, 415);
        const form = new FormData();
        form.append("purpose", "reference");
        form.append("file", file, file.name);
        const response = await fetch("https://api.mureka.ai/v1/files/upload", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY },
          body: form
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) return reply({ error: "mureka_upload_failed", message: data?.error?.message || data?.message || "Mureka a refusé le fichier.", detail: data }, 502);
        return reply({ status: "uploaded", provider: "Mureka", id: data.id, filename: data.filename || file.name, bytes: data.bytes || file.size, created_at: data.created_at || null });
      } catch (error) {
        return reply({ error: "reference_upload_failed", message: "Impossible de téléverser le fichier de référence." }, 502);
      }
    }

    if (url.pathname === "/api/vocal-clone" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      try {
        const incoming = await request.formData();
        const file = incoming.get("file");
        const description = String(incoming.get("description") || "").trim().slice(0, 1000);
        if (!(file instanceof File)) return reply({ error: "file_required", message: "Sélectionne un fichier audio de référence." }, 400);
        if (file.size < 1 || file.size > 20 * 1024 * 1024) return reply({ error: "invalid_file_size", message: "Le fichier audio doit faire au maximum 20 Mo." }, 413);
        if (!/\\.(mp3|m4a|wav|flac|aac|ogg)$/i.test(String(file.name || ""))) return reply({ error: "unsupported_file", message: "Format audio non pris en charge." }, 415);
        if (!description) return reply({ error: "description_required", message: "Décris le timbre vocal souhaité." }, 400);
        const form = new FormData();
        form.append("description", description);
        form.append("file", file, file.name);
        const response = await fetch("https://api.mureka.ai/v1/song/vocal-clone", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY },
          body: form
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.vocal_id) return reply({ error: "mureka_vocal_clone_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu créer le clone vocal.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", vocal_id: data.vocal_id, description: data.description || description, created_at: data.created_at || null });
      } catch {
        return reply({ error: "vocal_clone_request_failed", message: "Impossible de joindre Mureka pour cloner la voix." }, 502);
      }
    }

    if (url.pathname === "/api/lyrics/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const prompt = String(input.prompt || "").trim().slice(0, 2000);
      const title = String(input.title || "").trim().slice(0, 120);
      const description = String(input.description || "").trim().slice(0, 1500);
      const suppliedLyrics = String(input.lyrics || "").trim().slice(0, 5000);
      if (!prompt && !title && !description) return reply({ error: "prompt_required", message: "Indique le thème ou le titre de ta chanson." }, 400);
      const recent = await env.DB.prepare("SELECT COUNT(*) AS total FROM generation_jobs WHERE user_id = ? AND created_at >= datetime('now','-1 day')").bind(deviceId).first();
      if ((recent?.total || 0) >= 3) return reply({ error: "daily_limit_reached", message: "La limite de 3 demandes par appareil sur 24 heures est atteinte." }, 429);
      const lyricsPrompt = [prompt, title ? "Titre : " + title : "", description].filter(Boolean).join(". ").slice(0, 2000);
      try {
        const response = await fetch("https://api.mureka.ai/v1/lyrics/generate", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(suppliedLyrics ? { title: title || "Sans titre", lyrics: suppliedLyrics } : { prompt: lyricsPrompt })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_lyrics_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu générer les paroles.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "lyrics_request_failed", message: "Impossible de joindre Mureka pour générer les paroles." }, 502);
      }
    }

    if (url.pathname === "/api/midi-singing/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input; try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const singerId = String(input.singer_id || "").trim();
      const midiUrl = String(input.url || "").trim();
      if (!singerId) return reply({ error: "singer_id_required", message: "Choisis un singer_id." }, 400);
      if (!/^https?:\\/\\//i.test(midiUrl)) return reply({ error: "invalid_midi_url", message: "Fournis une URL MIDI commençant par http:// ou https://." }, 400);
      const payload = { singer_id: singerId, url: midiUrl };
      if (typeof input.f0 === "string" && input.f0.trim()) payload.f0 = input.f0.trim();
      try {
        const response = await fetch("https://api.mureka.ai/v1/midi-singing/generate", { method: "POST", headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_midi_singing_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu générer le chant MIDI.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch { return reply({ error: "midi_singing_request_failed", message: "Impossible de joindre Mureka pour générer le chant MIDI." }, 502); }
    }

    if (url.pathname === "/api/midi-singing/query" && request.method === "GET") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const taskId = String(url.searchParams.get("task_id") || "").trim();
      if (!taskId) return reply({ error: "task_id_required", message: "Fournis le task_id de la génération MIDI." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/midi-singing/query/" + encodeURIComponent(taskId), {
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_midi_query_failed", message: data?.error?.message || data?.message || "Impossible de vérifier le chant MIDI.", detail: data }, 502);
        return reply({ provider: "Mureka", result: data });
      } catch {
        return reply({ error: "midi_query_request_failed", message: "Impossible de joindre Mureka pour vérifier le chant MIDI." }, 502);
      }
    }

    if (url.pathname === "/api/uploads/add" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      try {
        const incoming = await request.formData();
        const file = incoming.get("file");
        const uploadId = String(incoming.get("upload_id") || "").trim();
        if (!(file instanceof File)) return reply({ error: "file_required", message: "Sélectionne le fichier audio à envoyer." }, 400);
        if (!uploadId) return reply({ error: "upload_id_required", message: "Fournis l’identifiant de la session créée avec /v1/uploads/create." }, 400);
        if (!/\.(mp3|m4a)$/i.test(file.name || "")) return reply({ error: "unsupported_file", message: "Pour le purpose fine-tuning, seuls les fichiers MP3 et M4A sont acceptés." }, 415);
        const form = new FormData();
        form.append("upload_id", uploadId);
        form.append("file", file, file.name);
        const response = await fetch("https://api.mureka.ai/v1/uploads/add", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY },
          body: form
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) return reply({ error: "mureka_upload_add_failed", message: data?.error?.message || data?.message || "Mureka n’a pas accepté cette partie du téléversement.", detail: data }, 502);
        return reply({ status: "part_uploaded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "upload_add_request_failed", message: "Impossible de transmettre le fichier à Mureka." }, 502);
      }
    }

    if (url.pathname === "/api/uploads/create" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const uploadName = String(input.upload_name || "").trim();
      const purpose = String(input.purpose || "").trim();
      if (!uploadName) return reply({ error: "upload_name_required", message: "Fournis le nom du fichier à téléverser." }, 400);
      if (!purpose) return reply({ error: "purpose_required", message: "Fournis le purpose demandé par Mureka." }, 400);
      if (uploadName.length > 255 || /[\\/\\\\]/.test(uploadName)) return reply({ error: "invalid_upload_name", message: "Le nom du fichier doit être un nom simple, sans chemin." }, 400);
      const payload = { upload_name: uploadName, purpose };
      if (input.bytes !== undefined && input.bytes !== null && input.bytes !== "") {
        const bytes = Number(input.bytes);
        if (!Number.isSafeInteger(bytes) || bytes <= 0) return reply({ error: "invalid_bytes", message: "bytes doit être un entier strictement positif." }, 400);
        payload.bytes = bytes;
      }
      try {
        const response = await fetch("https://api.mureka.ai/v1/uploads/create", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) return reply({ error: "mureka_upload_create_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu créer la session de téléversement.", detail: data }, 502);
        return reply({ status: "created", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "upload_create_request_failed", message: "Impossible de joindre Mureka pour créer la session de téléversement." }, 502);
      }
    }

    if (url.pathname === "/api/lyrics-video/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const songId = String(input.song_id || "").trim();
      const uploadAudioId = String(input.upload_audio_id || "").trim();
      if (Boolean(songId) === Boolean(uploadAudioId)) return reply({ error: "audio_source_required", message: "Fournis exactement song_id ou upload_audio_id." }, 400);
      const backgroundId = String(input.background_id || "").trim();
      if (!backgroundId) return reply({ error: "background_id_required", message: "Fournis le background_id du modèle d’arrière-plan Mureka." }, 400);
      const payload = { background_id: backgroundId };
      if (songId) payload.song_id = songId;
      if (uploadAudioId) payload.upload_audio_id = uploadAudioId;
      for (const key of ["cover", "title", "aspect_ratio", "layout"]) {
        if (input[key] !== undefined && input[key] !== "") {
          if (typeof input[key] !== "string") return reply({ error: "invalid_" + key, message: key + " doit être une chaîne de caractères." }, 400);
          payload[key] = input[key].trim();
        }
      }
      if (payload.cover && !/^https?:\\/\\//i.test(payload.cover)) return reply({ error: "invalid_cover_url", message: "cover doit être une URL HTTP(S) publique." }, 400);
      if (input.show_author_name !== undefined) {
        if (typeof input.show_author_name !== "boolean") return reply({ error: "invalid_show_author_name", message: "show_author_name doit être booléen." }, 400);
        payload.show_author_name = input.show_author_name;
      }
      const rowKeys = ["lyrics_start_row", "lyrics_end_row"];
      const timeKeys = ["selection_start", "selection_end"];
      const hasRows = rowKeys.some(key => input[key] !== undefined && input[key] !== "");
      const hasTimes = timeKeys.some(key => input[key] !== undefined && input[key] !== "");
      if (hasRows && hasTimes) return reply({ error: "mixed_selection_modes", message: "Utilise soit une plage de lignes de paroles, soit une plage temporelle, pas les deux." }, 400);
      if (hasRows) {
        if (!rowKeys.every(key => input[key] !== undefined && Number.isInteger(Number(input[key])) && Number(input[key]) >= 0)) return reply({ error: "invalid_lyrics_rows", message: "Fournis lyrics_start_row et lyrics_end_row comme entiers positifs ou nuls." }, 400);
        payload.lyrics_start_row = Number(input.lyrics_start_row);
        payload.lyrics_end_row = Number(input.lyrics_end_row);
        if (payload.lyrics_end_row < payload.lyrics_start_row) return reply({ error: "invalid_lyrics_rows", message: "lyrics_end_row doit être supérieur ou égal à lyrics_start_row." }, 400);
      } else if (hasTimes) {
        if (!timeKeys.every(key => input[key] !== undefined && Number.isInteger(Number(input[key])) && Number(input[key]) >= 0)) return reply({ error: "invalid_selection_range", message: "Fournis selection_start et selection_end comme millisecondes positives ou nulles." }, 400);
        payload.selection_start = Number(input.selection_start);
        payload.selection_end = Number(input.selection_end);
        if (payload.selection_end <= payload.selection_start) return reply({ error: "invalid_selection_range", message: "selection_end doit être supérieur à selection_start." }, 400);
      } else {
        return reply({ error: "selection_required", message: "Fournis une plage de lignes de paroles ou une plage temporelle." }, 400);
      }
      try {
        const response = await fetch("https://api.mureka.ai/v1/lyrics-video/generate", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_lyrics_video_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu générer la vidéo paroles.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data }, 202);
      } catch {
        return reply({ error: "lyrics_video_request_failed", message: "Impossible de joindre Mureka pour générer la vidéo paroles." }, 502);
      }
    }

    if (url.pathname === "/api/video/query" && request.method === "GET") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const taskId = String(url.searchParams.get("task_id") || "").trim();
      if (!taskId) return reply({ error: "task_id_required", message: "Fournis le task_id de la génération vidéo." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/video/query/" + encodeURIComponent(taskId), {
          method: "GET",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_video_query_failed", message: data?.error?.message || data?.message || "Impossible de vérifier la vidéo.", detail: data }, 502);
        return reply({ provider: "Mureka", result: data });
      } catch {
        return reply({ error: "video_query_request_failed", message: "Impossible de joindre Mureka pour vérifier la vidéo." }, 502);
      }
    }

    if (url.pathname === "/api/video/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const sourceKeys = ["song_id", "upload_audio_id", "url"];
      const suppliedSources = sourceKeys.filter(key => String(input[key] || "").trim());
      if (suppliedSources.length > 1) return reply({ error: "multiple_audio_sources", message: "Fournis au maximum une source audio : song_id, upload_audio_id ou url." }, 400);
      if (input.url && !/^https?:\/\//i.test(String(input.url).trim())) return reply({ error: "invalid_audio_url", message: "L’URL audio doit être une adresse HTTP(S) publique." }, 400);
      const payload = {};
      for (const key of ["song_id", "upload_audio_id", "url", "character", "background", "prompt", "model", "content", "duration", "execution_expires_after", "generate_audio", "priority", "ratio", "resolution", "tools"]) {
        if (input[key] !== undefined && input[key] !== "") payload[key] = input[key];
      }
      for (const key of ["audio_start", "audio_end"]) {
        if (input[key] !== undefined) {
          const value = Number(input[key]);
          if (!Number.isInteger(value) || value < 0) return reply({ error: "invalid_" + key, message: key + " doit être un entier positif en millisecondes." }, 400);
          payload[key] = value;
        }
      }
      if (payload.audio_start !== undefined && payload.audio_end !== undefined && payload.audio_end <= payload.audio_start) return reply({ error: "invalid_audio_range", message: "audio_end doit être supérieur à audio_start." }, 400);
      for (const key of ["show_lyrics_subtitle", "lip_sync", "generate_audio"]) {
        if (payload[key] !== undefined && typeof payload[key] !== "boolean") return reply({ error: "invalid_" + key, message: key + " doit être booléen." }, 400);
      }
      if (payload.character !== undefined && (!Array.isArray(payload.character) || payload.character.some(value => typeof value !== "string"))) return reply({ error: "invalid_character", message: "character doit être une liste d’URL ou de chaînes." }, 400);
      if (payload.content !== undefined && !Array.isArray(payload.content)) return reply({ error: "invalid_content", message: "content doit être une liste d’éléments de référence." }, 400);
      if (payload.prompt !== undefined && typeof payload.prompt !== "string") return reply({ error: "invalid_prompt" }, 400);
      if (input.show_lyrics_subtitle !== undefined) payload.show_lyrics_subtitle = input.show_lyrics_subtitle;
      if (input.lip_sync !== undefined) payload.lip_sync = input.lip_sync;
      try {
        const response = await fetch("https://api.mureka.ai/v1/video/generate", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_video_generate_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu générer la vidéo.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data }, 202);
      } catch {
        return reply({ error: "video_generate_request_failed", message: "Impossible de joindre Mureka pour générer la vidéo." }, 502);
      }
    }

    if (url.pathname === "/api/track/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input; try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const generateType = String(input.generate_type || "").trim();
      if (!generateType) return reply({ error: "generate_type_required", message: "Précise le type de piste à générer." }, 400);
      if (!!input.song_id === !!input.upload_audio_id && ["Vocals","Instrumental"].includes(generateType)) return reply({ error: "audio_source_required", message: "Pour Vocals ou Instrumental, fournis exactement song_id ou upload_audio_id." }, 400);
      const payload = { generate_type: generateType };
      for (const key of ["song_id","upload_audio_id","lyrics","prompt","vocal_gender","generate_start","generate_end"]) if (input[key] !== undefined && input[key] !== "") payload[key] = input[key];
      if (payload.generate_start !== undefined && (!Number.isFinite(Number(payload.generate_start)) || Number(payload.generate_start) < 0)) return reply({ error: "invalid_generate_start" }, 400);
      if (payload.generate_end !== undefined && (!Number.isFinite(Number(payload.generate_end)) || Number(payload.generate_end) < 0)) return reply({ error: "invalid_generate_end" }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/track/generate", { method: "POST", headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_track_generate_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu générer la piste.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch { return reply({ error: "track_generate_request_failed" }, 502); }
    }

    if (url.pathname === "/api/song/region-edit" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input; try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const songId = String(input.song_id || "").trim(), uploadId = String(input.upload_audio_id || "").trim();
      if (songId === uploadId) return reply({ error: "audio_source_required", message: "Fournis exactement song_id ou upload_audio_id." }, 400);
      if (!Number.isFinite(Number(input.edit_start)) || !Number.isFinite(Number(input.edit_end)) || Number(input.edit_start) < 0 || Number(input.edit_end) <= Number(input.edit_start)) return reply({ error: "invalid_edit_range", message: "La plage doit avoir un début positif ou nul et une fin supérieure au début." }, 400);
      const payload = { edit_start: Number(input.edit_start), edit_end: Number(input.edit_end) };
      if (songId) payload.song_id = songId; if (uploadId) payload.upload_audio_id = uploadId;
      if (typeof input.lyrics === "string") payload.lyrics = input.lyrics;
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/region-edit", { method: "POST", headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_region_edit_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu modifier cette région.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch { return reply({ error: "region_edit_request_failed" }, 502); }
    }

    if (url.pathname === "/api/song/remix" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input; try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const songId = String(input.song_id || "").trim(), uploadId = String(input.upload_audio_id || "").trim();
      if (songId === uploadId) return reply({ error: "audio_source_required", message: "Fournis exactement song_id ou upload_audio_id." }, 400);
      if (!String(input.prompt || "").trim()) return reply({ error: "prompt_required", message: "Fournis un prompt pour le remix." }, 400);
      const payload = { prompt: String(input.prompt).trim() };
      if (songId) payload.song_id = songId; if (uploadId) payload.upload_audio_id = uploadId;
      for (const key of ["lyrics","model","n"]) if (input[key] !== undefined && input[key] !== "") payload[key] = input[key];
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/remix", { method: "POST", headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_remix_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu remixer ce morceau.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch { return reply({ error: "song_remix_request_failed" }, 502); }
    }

    if (url.pathname === "/api/voice-training/create" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input; try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const singerId = String(input.singer_id || "").trim();
      if (!singerId) return reply({ error: "singer_id_required", message: "Fournis un singer_id." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/voice-training/create", { method: "POST", headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ singer_id: singerId }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_voice_training_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu créer l’entraînement vocal.", detail: data }, 502);
        return reply({ status: "submitted", provider: "Mureka", result: data });
      } catch { return reply({ error: "voice_training_request_failed" }, 502); }
    }

    if (url.pathname === "/api/song/stem" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const audioUrl = String(input.url || "").trim();
      if (!audioUrl) return reply({ error: "url_required", message: "Fournis une URL audio ou une URL data:audio encodée en base64." }, 400);
      const isHttpUrl = /^https?:\\/\\//i.test(audioUrl);
      const isAudioDataUrl = /^data:audio\\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(audioUrl);
      if (!isHttpUrl && !isAudioDataUrl) return reply({ error: "invalid_audio_url", message: "L’URL doit être HTTP(S) ou une URL data:audio encodée en base64." }, 400);
      const payload = { url: audioUrl };
      if (typeof input.model === "string" && input.model.trim()) payload.model = input.model.trim();
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/stem", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_song_stem_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu séparer les pistes.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "song_stem_request_failed", message: "Impossible de joindre Mureka pour séparer les pistes." }, 502);
      }
    }

    if (url.pathname === "/api/song/transcribe" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const songId = String(input.song_id || "").trim();
      const uploadAudioId = String(input.upload_audio_id || "").trim();
      const audioUrl = String(input.url || "").trim();
      const supplied = [songId, uploadAudioId, audioUrl].filter(Boolean);
      if (supplied.length !== 1) return reply({ error: "invalid_audio_source", message: "Fournis exactement un seul champ parmi song_id, upload_audio_id ou url." }, 400);
      if (audioUrl && !/^https?:\\/\\//i.test(audioUrl)) return reply({ error: "invalid_audio_url", message: "L’URL doit commencer par http:// ou https://." }, 400);
      const payload = {};
      if (songId) payload.song_id = songId;
      if (uploadAudioId) payload.upload_audio_id = uploadAudioId;
      if (audioUrl) payload.url = audioUrl;
      if (typeof input.title === "string" && input.title.trim()) payload.title = input.title.trim();
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/transcribe", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_song_transcribe_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu transcrire ce morceau.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "song_transcribe_request_failed", message: "Impossible de joindre Mureka pour transcrire le morceau." }, 502);
      }
    }

    if (url.pathname === "/api/song/describe" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const audioUrl = String(input.url || "").trim();
      if (!audioUrl) return reply({ error: "url_required", message: "Fournis une URL audio ou une URL data:audio encodée en base64." }, 400);
      const isHttpUrl = /^https?:\\/\\//i.test(audioUrl);
      const isAudioDataUrl = /^data:audio\\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(audioUrl);
      if (!isHttpUrl && !isAudioDataUrl) return reply({ error: "invalid_audio_url", message: "L’URL doit être HTTP(S) ou une URL data:audio encodée en base64." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/describe", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ url: audioUrl })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_song_describe_failed", message: data?.error?.message || data?.message || "Mureka n’a pas pu décrire ce morceau.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "song_describe_request_failed", message: "Impossible de joindre Mureka pour décrire le morceau." }, 502);
      }
    }

    if (url.pathname === "/api/song/recognize" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      if (!getDeviceId(request)) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const uploadAudioId = String(input.upload_audio_id || "").trim();
      if (!uploadAudioId) return reply({ error: "upload_audio_id_required", message: "Fournis l'identifiant du fichier audio téléversé." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/recognize", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ upload_audio_id: uploadAudioId })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_song_recognize_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu reconnaître ce morceau.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "song_recognize_request_failed", message: "Impossible de joindre Mureka pour reconnaître le morceau." }, 502);
      }
    }

    if (url.pathname === "/api/song/extend" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      if (!getDeviceId(request)) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const songId = String(input.song_id || "").trim();
      const uploadAudioId = String(input.upload_audio_id || "").trim();
      const lyrics = String(input.lyrics || "").trim();
      const extendAt = Number(input.extend_at);
      const extendType = String(input.extend_type || "").trim();
      const model = String(input.model || "").trim();
      if (Boolean(songId) === Boolean(uploadAudioId)) return reply({ error: "audio_source_required", message: "Fournis song_id ou upload_audio_id, mais pas les deux." }, 400);
      if (!lyrics || lyrics.length > 5000) return reply({ error: "invalid_lyrics", message: "Les paroles sont obligatoires (maximum 5 000 caractères)." }, 400);
      if (!Number.isFinite(extendAt) || extendAt < 0) return reply({ error: "invalid_extend_at", message: "Le point de prolongation doit être un nombre de millisecondes positif." }, 400);
      if (extendType && !["head","tail"].includes(extendType)) return reply({ error: "invalid_extend_type", message: "extend_type doit être head ou tail." }, 400);
      if (model && !["mureka-7.6","mureka-8"].includes(model)) return reply({ error: "invalid_model", message: "Modèle accepté : mureka-7.6 ou mureka-8." }, 400);
      const payload = { ...(songId ? { song_id: songId } : { upload_audio_id: uploadAudioId }), lyrics, extend_at: extendAt };
      if (extendType) payload.extend_type = extendType;
      if (model) payload.model = model;
      try {
        const response = await fetch("https://api.mureka.ai/v1/song/extend", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) return reply({ error: "mureka_song_extend_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu prolonger le morceau.", detail: data }, 502);
        return reply({ status: "accepted", provider: "Mureka", result: data });
      } catch {
        return reply({ error: "song_extend_request_failed", message: "Impossible de joindre Mureka pour prolonger le morceau." }, 502);
      }
    }

    if (url.pathname === "/api/lyrics/extend" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const lyrics = String(input.lyrics || "").trim();
      if (!lyrics) return reply({ error: "lyrics_required", message: "Ajoute les paroles à prolonger." }, 400);
      if (lyrics.length > 5000) return reply({ error: "lyrics_too_long", message: "Les paroles ne doivent pas dépasser 5 000 caractères." }, 400);
      try {
        const response = await fetch("https://api.mureka.ai/v1/lyrics/extend", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ lyrics })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.lyrics !== "string") return reply({ error: "mureka_lyrics_extend_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu prolonger les paroles.", detail: data }, 502);
        return reply({ status: "succeeded", provider: "Mureka", lyrics: data.lyrics });
      } catch {
        return reply({ error: "lyrics_extend_request_failed", message: "Impossible de joindre Mureka pour prolonger les paroles." }, 502);
      }
    }

    if (url.pathname === "/api/soundtrack/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const imageId = String(input.image_id || "").trim();
      const videoId = String(input.video_id || "").trim();
      if (!!imageId === !!videoId) return reply({ error: "media_id_required", message: "Fournis un seul identifiant : image_id ou video_id." }, 400);
      const prompt = String(input.prompt || "").trim();
      if (!prompt) return reply({ error: "prompt_required", message: "Décris la bande sonore souhaitée." }, 400);
      const model = String(input.model || "auto");
      const n = Number(input.n ?? 1);
      if (!["auto"].includes(model)) return reply({ error: "invalid_model", message: "Modèle non pris en charge pour cette intégration." }, 400);
      if (!Number.isInteger(n) || n < 1 || n > 4) return reply({ error: "invalid_count", message: "Le nombre de versions doit être entre 1 et 4." }, 400);
      const body = { ...(imageId ? { image_id: imageId } : { video_id: videoId }), model, prompt, n };
      if (input.audio_start !== undefined) body.audio_start = Number(input.audio_start);
      if (input.audio_end !== undefined) body.audio_end = Number(input.audio_end);
      if ((body.audio_start !== undefined && (!Number.isFinite(body.audio_start) || body.audio_start < 0)) ||
          (body.audio_end !== undefined && (!Number.isFinite(body.audio_end) || body.audio_end <= (body.audio_start ?? -1)))) {
        return reply({ error: "invalid_audio_range", message: "La plage audio doit être valide et exprimée en millisecondes." }, 400);
      }
      try {
        const response = await fetch("https://api.mureka.ai/v1/soundtrack/generate", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_soundtrack_failed", message: data?.error?.message || data?.message || "Mureka n'a pas pu générer la bande sonore.", detail: data }, 502);
        return reply({ status: "accepted", provider: "Mureka", ...data });
      } catch {
        return reply({ error: "soundtrack_request_failed", message: "Impossible de joindre Mureka pour générer la bande sonore." }, 502);
      }
    }

    if (url.pathname === "/api/generate" && request.method === "POST") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured", message: "La clé API Mureka doit être configurée dans Cloudflare." }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required", message: "Identifiant de l'appareil manquant." }, 400);

      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const title = String(input.title || "Sans titre").trim().slice(0, 100);
      const styleText = String(input.style || "").trim().slice(0, 500);
      const lyrics = String(input.lyrics || "").trim().slice(0, 5000);
      const referenceId = String(input.referenceId || "").trim().slice(0, 200);
      const instrumental = input.instrumental === true;
      const mode = ["Agent","Personnalisé","Remix"].includes(input.mode) ? input.mode : "Agent";
      if (!lyrics && !styleText) return reply({ error: "prompt_required", message: "Ajoute des paroles ou une description musicale." }, 400);
      if (instrumental && lyrics) return reply({ error: "instrumental_with_lyrics", message: "Retire les paroles pour créer une version instrumentale." }, 400);
      if (referenceId && lyrics) return reply({ error: "reference_requires_prompt_mode", message: "Pour utiliser une piste de référence, vide les paroles et décris le style souhaité." }, 400);

      const styleParts = styleText.split(/[,;|]/).map(s => s.trim().toLowerCase()).filter(Boolean);
      const styles = [...new Set(styleParts.filter(s => validStyles.has(s)))].slice(0, 5);
      const direction = [
        "Titre: " + title + ".",
        "Direction musicale: " + (styleText || "composition originale et actuelle") + ".",
        mode === "Remix" ? "Créer une nouvelle interprétation originale avec un arrangement distinct, sans copier un enregistrement existant." : "",
        instrumental ? "Musique entièrement instrumentale, sans voix ni paroles." : "",
        lyrics ? "Respecter les paroles fournies et leur structure." : "Écrire des paroles originales avec un refrain mémorable, en français québécois lorsque pertinent."
      ].filter(Boolean).join(" ");
      const jobId = crypto.randomUUID();

      try {
        const recent = await env.DB.prepare("SELECT COUNT(*) AS total FROM generation_jobs WHERE user_id = ? AND created_at >= datetime('now','-1 day')").bind(deviceId).first();
        if ((recent?.total || 0) >= 3) return reply({ error: "daily_limit_reached", message: "La limite de 3 générations par appareil sur 24 heures est atteinte." }, 429);

        await env.DB.prepare("INSERT OR IGNORE INTO users (id) VALUES (?)").bind(deviceId).run();
        await env.DB.prepare("INSERT INTO generation_jobs (id,user_id,mode,prompt,status,audio_key) VALUES (?,?,?,?,?,?)")
          .bind(jobId, deviceId, mode, direction, "queued", null).run();

        const endpoint = lyrics ? "/v1/song/generate" : "/v1/song/easy-generate";
        const model = ["auto","mureka-9.5","mureka-9.6"].includes(input.model) ? input.model : "auto";
        const supportsDuration = model === "mureka-9.5" || model === "mureka-9.6";
        const duration = Number(input.duration || 180);
        if (!referenceId && supportsDuration && (!Number.isInteger(duration) || duration < 120 || duration > 300)) {
          await env.DB.prepare("UPDATE generation_jobs SET status='failed' WHERE id=?").bind(jobId).run();
          return reply({ error: "invalid_duration", message: "Avec Mureka 9.5/9.6, la durée doit être comprise entre 120 et 300 secondes." }, 400);
        }
        const durationOption = supportsDuration && !referenceId ? { duration } : {};
        const payload = lyrics
          ? { model, n: 1, lyrics, prompt: (styleText || "original contemporary song").slice(0, 1024), ...durationOption }
          : { model, n: Math.min(2, Math.max(1, Number(input.n) || 1)), styles: styles.length ? styles : ["pop"], prompt: direction.slice(0, 2000), ...(referenceId ? { reference_id: referenceId } : durationOption) };

        const response = await fetch("https://api.mureka.ai" + endpoint, {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) {
          await env.DB.prepare("UPDATE generation_jobs SET status='failed' WHERE id=?").bind(jobId).run();
          return reply({ error: "mureka_request_failed", message: data?.error?.message || data?.message || "Mureka a refusé la demande.", detail: data, jobId }, 502);
        }
        await env.DB.prepare("UPDATE generation_jobs SET status=?, audio_key=? WHERE id=?")
          .bind(data.status || "preparing", "mureka:" + data.id, jobId).run();
        return reply({ jobId, taskId: data.id, status: data.status || "preparing", provider: "Mureka" }, 202);
      } catch (error) {
        try { await env.DB.prepare("UPDATE generation_jobs SET status='failed' WHERE id=?").bind(jobId).run(); } catch {}
        return reply({ error: "generation_start_failed", message: "Impossible de démarrer la génération." }, 502);
      }
    }

    const match = url.pathname.match(/^\/api\/generate\/([a-f0-9-]{36})$/i);
    if (match && request.method === "GET") {
      if (!env.MUREKA_API_KEY) return reply({ error: "generation_not_configured" }, 503);
      const deviceId = getDeviceId(request);
      if (!deviceId) return reply({ error: "device_id_required" }, 400);
      const jobId = match[1];
      try {
        const job = await env.DB.prepare("SELECT id,status,audio_key FROM generation_jobs WHERE id=? AND user_id=?").bind(jobId, deviceId).first();
        if (!job) return reply({ error: "job_not_found" }, 404);
        if (!job.audio_key || !job.audio_key.startsWith("mureka:")) return reply({ error: "task_id_missing" }, 409);
        const taskId = job.audio_key.slice(7);
        const response = await fetch("https://api.mureka.ai/v1/song/query/" + encodeURIComponent(taskId), {
          headers: { "Authorization": "Bearer " + env.MUREKA_API_KEY }
        });
        const task = await response.json().catch(() => ({}));
        if (!response.ok) return reply({ error: "mureka_query_failed", message: task?.error?.message || "Impossible de vérifier la génération." }, 502);
        await env.DB.prepare("UPDATE generation_jobs SET status=? WHERE id=?").bind(task.status || job.status, jobId).run();
        if (terminal.has(task.status) && task.status !== "succeeded") {
          return reply({ jobId, status: task.status, message: task.failed_reason || "La génération n'a pas abouti." });
        }
        const choices = (task.choices || []).map((choice, index) => ({
          index, id: choice.id || null, url: choice.url || null,
          wavUrl: choice.wav_url || null, flacUrl: choice.flac_url || null,
          streamUrl: choice.stream_url || null, duration: choice.duration || null,
          title: choice.title || "HOLIKA - Création " + (index + 1)
        })).filter(choice => choice.url || choice.wavUrl || choice.flacUrl || choice.streamUrl);
        return reply({ jobId, status: task.status || job.status, choices, model: task.model || null, watermarked: !!task.watermarked });
      } catch {
        return reply({ error: "generation_status_failed", message: "Erreur lors de la vérification du résultat." }, 502);
      }
    }

    return reply({ error: "not_found" }, 404);
  }
};
