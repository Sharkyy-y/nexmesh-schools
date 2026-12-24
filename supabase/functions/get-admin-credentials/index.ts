import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const allowedOrigins = [
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
];

function corsHeaders(origin: string) {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

Deno.serve((req: Request) => {
    const origin = req.headers.get("Origin") || "";

    if (!allowedOrigins.includes(origin)) {
        return new Response("Origin not allowed.", { status: 403 });
    }

    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders(origin) });
    }

    if (req.method !== "POST") {
        return Response.json(
            { success: false, error: "Method not allowed." },
            { status: 405, headers: { ...corsHeaders(origin), "Cache-Control": "no-store" } }
        );
    }

    return Response.json(
        {
            success: false,
            error: "Password retrieval is disabled. Use Reset Password to issue a new one-time temporary password."
        },
        {
            status: 410,
            headers: {
                ...corsHeaders(origin),
                "Cache-Control": "no-store, private",
                "Pragma": "no-cache"
            }
        }
    );
});

