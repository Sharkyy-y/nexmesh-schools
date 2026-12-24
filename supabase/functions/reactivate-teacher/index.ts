
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

function getCorsHeaders(origin: string | null) {
    return {
        "Access-Control-Allow-Origin":
            origin && allowedOrigins.has(origin) ? origin : "",
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function response(
    body: Record<string, unknown>,
    status: number,
    headers: Record<string, string>
) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...headers,
            "Content-Type": "application/json"
        }
    });
}

Deno.serve(async (req) => {
    const origin = req.headers.get("origin");
    const corsHeaders = getCorsHeaders(origin);

    if (origin && !allowedOrigins.has(origin)) {
        return response({ success: false, message: "Origin not allowed." }, 403, corsHeaders);
    }

    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
        return response({ success: false, message: "Method not allowed." }, 405, corsHeaders);
    }

    try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            throw new Error("Server configuration is incomplete.");
        }

        const authorization = req.headers.get("Authorization");

        if (!authorization?.startsWith("Bearer ")) {
            return response({ success: false, message: "Authentication required." }, 401, corsHeaders);
        }

        const token = authorization.replace("Bearer ", "");

        const supabase = createClient(supabaseUrl, serviceRoleKey, {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            }
        });

        // Verify the requesting user.
        const { data: authData, error: authError } =
            await supabase.auth.getUser(token);

        if (authError || !authData.user) {
            return response({ success: false, message: "Invalid session." }, 401, corsHeaders);
        }

        const adminId = authData.user.id;

        // Verify active administrator and school.
                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== authData.user.id) {
            return response({ success: false, message: "Invalid session." }, 401, corsHeaders);
        }

        if (claims.aal !== "aal2") {
            return response({ success: false, message: "Administrator MFA verification is required." }, 403, corsHeaders);
        }

        // Privileged admin actions require a verified second factor.
const { data: admin, error: adminError } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", adminId)
            .maybeSingle();

        if (
            adminError ||
            !admin ||
            admin.role !== "admin" ||
            admin.is_active !== true ||
            !admin.school_id
        ) {
            return response({ success: false, message: "Administrator access denied." }, 403, corsHeaders);
        }

        const body = await req.json();
        const teacherId = body.teacherId;

        if (
            typeof teacherId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(teacherId)
        ) {
            return response({ success: false, message: "Invalid teacher ID." }, 400, corsHeaders);
        }

        // Verify the teacher profile belongs to this school.
        const { data: teacherProfile, error: profileError } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .maybeSingle();

        if (
            profileError ||
            !teacherProfile ||
            teacherProfile.role !== "teacher"
        ) {
            return response({ success: false, message: "Teacher not found in your school." }, 404, corsHeaders);
        }

        // Verify the teacher record belongs to the same school.
        const { data: teacher, error: teacherError } = await supabase
            .from("teachers")
            .select("id, school_id, is_active")
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .maybeSingle();

        if (teacherError || !teacher) {
            return response({ success: false, message: "Teacher record not found." }, 404, corsHeaders);
        }

        if (teacherProfile.is_active && teacher.is_active) {
            return response({ success: true, message: "Teacher is already active." }, 200, corsHeaders);
        }

        // Restore the teacher profile first.
        const { error: profileUpdateError } = await supabase
            .from("profiles")
            .update({ is_active: true })
            .eq("id", teacherId)
            .eq("school_id", admin.school_id);

        if (profileUpdateError) {
            throw new Error("Could not reactivate the teacher profile.");
        }

        // Restore the teacher record.
        const { error: teacherUpdateError } = await supabase
            .from("teachers")
            .update({ is_active: true })
            .eq("id", teacherId)
            .eq("school_id", admin.school_id);

        if (teacherUpdateError) {
            await supabase
                .from("profiles")
                .update({ is_active: false })
                .eq("id", teacherId)
                .eq("school_id", admin.school_id);

            throw new Error("Could not reactivate the teacher record.");
        }

        // Lift the Supabase Auth ban.
        const { error: unbanError } =
            await supabase.auth.admin.updateUserById(
                teacherId,
                { ban_duration: "none" }
            );

        if (unbanError) {
            // Fail closed if Auth reactivation fails.
            await supabase
                .from("teachers")
                .update({ is_active: false })
                .eq("id", teacherId)
                .eq("school_id", admin.school_id);

            await supabase
                .from("profiles")
                .update({ is_active: false })
                .eq("id", teacherId)
                .eq("school_id", admin.school_id);

            throw new Error("Auth reactivation failed. Database access has been disabled again.");
        }

        return response({
            success: true,
            message: "Teacher reactivated successfully."
        }, 200, corsHeaders);

    } catch (error) {
        console.error("TEACHER REACTIVATION ERROR:", error);

        return response({
            success: false,
            message: error instanceof Error
                ? error.message
                : "An unexpected error occurred."
        }, 500, corsHeaders);
    }
});
