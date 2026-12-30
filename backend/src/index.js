const headers = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,OPTIONS",
  "access-control-allow-headers": "content-type,authorization"
};
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (request.method !== "GET") return reply({ error: "method_not_allowed" }, 405);

    if (url.pathname === "/health") {
      try {
        const row = await env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='users'"
        ).first();
        return reply({ app: "HOLIKA", status: row ? "ok" : "database_not_ready", database: !!row });
      } catch {
        return reply({ app: "HOLIKA", status: "database_error" }, 503);
      }
    }

    if (url.pathname === "/api/plans") {
      return reply({
        currency: "CAD",
        plans: [
          { id: "free", name: "Freemium", price: 0, period: "month" },
          { id: "premium", name: "Premium", price: 7.99, period: "month" },
          { id: "ultimate", name: "Ultimate", price: 14.99, period: "month" }
        ],
        activePayments: false,
        activeGeneration: false
      });
    }

    return reply({ error: "not_found" }, 404);
  }
};
