const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,x-device-id"
};
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: jsonHeaders });
const plans = [
  { id: "free", name: "Freemium", price: 0, period: "month" },
  { id: "premium", name: "Premium", price: 7.99, period: "month" },
  { id: "ultimate", name: "Ultimate", price: 14.99, period: "month" }
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: jsonHeaders });

    if (url.pathname === "/health" && request.method === "GET") {
      try {
        const row = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='generation_jobs'").first();
        return reply({ app: "HOLIKA", status: row ? "ok" : "database_not_ready", database: !!row, generationProvider: !!env.ELEVENLABS_API_KEY });
      } catch { return reply({ app: "HOLIKA", status: "database_error" }, 503); }
    }

    if (url.pathname === "/api/plans" && request.method === "GET") {
      return reply({ currency: "CAD", plans, activePayments: false, activeGeneration: !!env.ELEVENLABS_API_KEY });
    }

    if (url.pathname === "/api/generate" && request.method === "POST") {
      if (!env.ELEVENLABS_API_KEY) return reply({ error: "generation_not_configured", message: "Le moteur musical doit être activé par l'administrateur." }, 503);
      const deviceId = request.headers.get("x-device-id") || "";
      if (!/^[a-zA-Z0-9_-]{16,80}$/.test(deviceId)) return reply({ error: "device_id_required" }, 400);
      let input;
      try { input = await request.json(); } catch { return reply({ error: "invalid_json" }, 400); }
      const style = String(input.style || "").trim().slice(0, 300);
      const lyrics = String(input.lyrics || "").trim().slice(0, 3500);
      const title = String(input.title || "Sans titre").trim().slice(0, 100);
      const mode = ["Agent", "Personnalisé", "Remix"].includes(input.mode) ? input.mode : "Agent";
      const instrumental = !!input.instrumental;
      const duration = Math.max(30, Math.min(180, Number(input.duration) || 90));
      if (!style && !lyrics) return reply({ error: "prompt_required", message: "Ajoute une description ou des paroles." }, 400);
      const prompt = [
        "Create an original, complete song. Title: " + title + ".",
        "Musical direction: " + (style || "Create an original contemporary arrangement."),
        mode === "Remix" ? "Create a fresh reinterpretation with a new arrangement; do not copy any existing recording." : "",
        instrumental ? "Instrumental only. Absolutely no vocals or spoken words." : "Vocals in French (Québec French when appropriate).",
        lyrics ? "Use these exact user-provided lyrics as the song's lyrics, preserving their wording and section labels:\n" + lyrics : "Write original lyrics that fit the musical direction."
      ].filter(Boolean).join("\n\n");
      const id = crypto.randomUUID();
      try {
        const recent = await env.DB.prepare("SELECT COUNT(*) AS total FROM generation_jobs WHERE user_id = ? AND created_at >= datetime('now','-1 day')").bind(deviceId).first();
        if ((recent?.total || 0) >= 3) return reply({ error: "daily_limit_reached", message: "Limite gratuite de 3 créations par appareil atteinte pour aujourd'hui." }, 429);
        await env.DB.prepare("INSERT INTO generation_jobs (id,user_id,mode,prompt,status,audio_key) VALUES (?,?,?,?,?,?)").bind(id, deviceId, mode, prompt, "processing", null).run();
        const response = await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128", {
          method: "POST",
          headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "content-type": "application/json", "accept": "audio/mpeg" },
          body: JSON.stringify({ prompt, music_length_ms: duration * 1000, model_id: "music_v2_5" })
        });
        if (!response.ok) {
          const detail = (await response.text()).slice(0, 800);
          await env.DB.prepare("UPDATE generation_jobs SET status='failed' WHERE id=?").bind(id).run();
          return reply({ error: "provider_error", message: "Le fournisseur musical a refusé la demande.", detail, jobId: id }, 502);
        }
        const audio = await response.arrayBuffer();
        await env.DB.prepare("UPDATE generation_jobs SET status='completed', audio_key=? WHERE id=?").bind("generated:" + id, id).run();
        return new Response(audio, {
          headers: {
            "content-type": response.headers.get("content-type") || "audio/mpeg",
            "content-disposition": 'attachment; filename="HOLIKA-' + id + '.mp3"',
            "cache-control": "no-store",
            "access-control-allow-origin": "*",
            "access-control-expose-headers": "content-disposition,x-holika-job-id",
            "x-holika-job-id": id
          }
        });
      } catch (error) {
        try { await env.DB.prepare("UPDATE generation_jobs SET status='failed' WHERE id=?").bind(id).run(); } catch {}
        return reply({ error: "generation_failed", message: "La génération a échoué. Réessaie plus tard." }, 502);
      }
    }

    return reply({ error: "not_found" }, 404);
  }
};
