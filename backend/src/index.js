const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type,authorization"
    }});
    if (url.pathname === "/health") return json({ app: "HOLIKA", status: "ok" });
    if (url.pathname === "/api/plans") return json({
      plans: [
        { id: "free", name: "Freemium", priceCad: 0 },
        { id: "premium", name: "Premium", priceCad: 7.99 },
        { id: "ultimate", name: "Ultimate", priceCad: 14.99 }
      ],
      paymentStatus: "not_configured"
    });
    return json({ error: "not_found" }, 404);
  }
};
