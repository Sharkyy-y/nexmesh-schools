
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = [
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
];

function cors(origin: string | null) {
    return {
        "Access-Control-Allow-Origin":
            origin && allowedOrigins.includes(origin)
                ? origin
                : allowedOrigins[0],
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function response(
    data: unknown,
    status: number,
    headers: Record<string, string>
) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...headers,
            "Content-Type": "application/json",
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff"
        }
    });
}


async function hashLoginIdentifier(identifier: string): Promise<string> {
    const normalized = identifier.trim().toLowerCase();
    const bytes = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async request => {
    const origin = request.headers.get("origin");
    const headers = cors(origin);

    if (origin && !allowedOrigins.includes(origin)) {
        return response({ error: "Request not allowed." }, 403, headers);
    }

    if (request.method === "OPTIONS") {
        return new Response("ok", { headers });
    }

    if (request.method !== "POST") {
        return response({ error: "Method not allowed." }, 405, headers);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!url || !serviceKey || !anonKey) {
        return response(
            { error: "Server configuration is incomplete." },
            500,
            headers
        );
    }

    const adminClient = createClient(url, serviceKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });

    const authClient = createClient(url, anonKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });

    try {
        const contentLength = Number(request.headers.get("content-length") || 0);

        if (Number.isFinite(contentLength) && contentLength > 8192) {
            return response(
                { error: "The login request is too large." },
                413,
                headers
            );
        }

        const body = await request.json();

        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return response(
                { error: "Invalid login details." },
                400,
                headers
            );
        }

        const identifier = String(body.identifier || "").trim();
        const password = String(body.password || "");

        if (
            !identifier ||
            !password ||
            identifier.length > 254 ||
            password.length > 256
        ) {
            return response(
                { error: "Invalid login details." },
                400,
                headers
            );
        }

        const identifierHash = await hashLoginIdentifier(identifier);
        const { data: allowedToAttempt, error: limitCheckError } =
            await adminClient.rpc("parent_login_rate_limit_check", {
                p_identifier_hash: identifierHash
            });

        if (limitCheckError) {
            console.error("Parent login rate-limit check failed:", limitCheckError.message);
            return response({ error: "Sign-in is temporarily unavailable. Please try again shortly." }, 503, headers);
        }

        if (allowedToAttempt !== true) {
            return response({ error: "Too many sign-in attempts. Please wait 15 minutes before trying again." }, 429, headers);
        }

        let query = adminClient
            .from("profiles")
            .select("id, role, email, username, phone, is_active, school_id")
            .eq("role", "parent");

        if (identifier.includes("@")) {
            query = query.eq("email", identifier.toLowerCase());
        } else if (identifier.startsWith("+")) {
            const normalizedPhone = identifier.replace(/[\s()-]/g, "");

            if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
                return response(
                    { error: "Invalid login details." },
                    401,
                    headers
                );
            }

            query = query.eq("phone", normalizedPhone);
        } else {
            query = query.eq("username", identifier.toLowerCase());
        }

        const { data: profiles, error: profileError } =
            await query.limit(2);

        if (
            profileError ||
            !profiles ||
            profiles.length !== 1
        ) {
            await adminClient.rpc("parent_login_rate_limit_fail", { p_identifier_hash: identifierHash });
            return response(
                { error: "Invalid login details." },
                401,
                headers
            );
        }

        const profile = profiles[0];

        // Reject deactivated or unassigned parent accounts before authentication.
        if (profile.is_active !== true || !profile.school_id) {
            await adminClient.rpc("parent_login_rate_limit_fail", { p_identifier_hash: identifierHash });
            return response(
                { error: "Invalid login details." },
                401,
                headers
            );
        }

        // Retrieve the internal Auth email without exposing it
        // to the browser.
        const {
            data: authUser,
            error: userError
        } = await adminClient.auth.admin.getUserById(profile.id);

        if (
            userError ||
            authUser.user?.id !== profile.id ||
            !authUser.user?.email
        ) {
            await adminClient.rpc("parent_login_rate_limit_fail", { p_identifier_hash: identifierHash });
            return response(
                { error: "Invalid login details." },
                401,
                headers
            );
        }

        // Authenticate through Supabase Auth.
        const {
            data: loginData,
            error: loginError
        } = await authClient.auth.signInWithPassword({
            email: authUser.user.email,
            password
        });

        if (
            loginError ||
            !loginData.session ||
            !loginData.user ||
            loginData.user.id !== profile.id
        ) {
            await adminClient.rpc("parent_login_rate_limit_fail", { p_identifier_hash: identifierHash });
            return response(
                { error: "Invalid login details." },
                401,
                headers
            );
        }

        await adminClient.rpc("parent_login_rate_limit_clear", { p_identifier_hash: identifierHash });

        return response(
            {
                success: true,
                session: loginData.session,
                user: {
                    id: loginData.user.id,
                    role: "parent"
                }
            },
            200,
            headers
        );

    } catch (error) {
        console.error("parent-login error:", error);

        return response(
            { error: "Unable to sign in. Please try again." },
            500,
            headers
        );
    }
});
