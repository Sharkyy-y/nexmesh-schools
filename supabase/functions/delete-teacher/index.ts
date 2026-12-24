
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

function getCorsHeaders(origin: string | null) {
    const allowedOrigin =
        origin && allowedOrigins.has(origin)
            ? origin
            : "https://sharkyy-y.github.io";

    return {
        "Access-Control-Allow-Origin": allowedOrigin,
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function jsonResponse(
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
    const corsHeaders = getCorsHeaders(
        req.headers.get("Origin")
    );

    if (req.method === "OPTIONS") {
        return new Response("ok", {
            status: 200,
            headers: corsHeaders
        });
    }

    if (req.method !== "POST") {
        return jsonResponse({
            success: false,
            error: "Method not allowed."
        }, 405, corsHeaders);
    }

    try {
        const supabaseUrl =
            Deno.env.get("SUPABASE_URL");

        const serviceKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceKey) {
            throw new Error(
                "Server configuration is incomplete."
            );
        }

        const supabase = createClient(
            supabaseUrl,
            serviceKey,
            {
                auth: {
                    autoRefreshToken: false,
                    persistSession: false
                }
            }
        );

        // AUTHENTICATION

        const authHeader =
            req.headers.get("Authorization");

        if (!authHeader?.startsWith("Bearer ")) {
            return jsonResponse({
                success: false,
                error: "Missing or invalid authorization."
            }, 401, corsHeaders);
        }

        const token = authHeader.slice(7);

        const {
            data: { user },
            error: userError
        } = await supabase.auth.getUser(token);

        if (userError || !user) {
            return jsonResponse({
                success: false,
                error: "Invalid authentication."
            }, 401, corsHeaders);
        }

        // VERIFY ACTIVE ADMIN AND SCHOOL

                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return jsonResponse({ success: false, error: "Invalid authentication." }, 401, corsHeaders);
        }

        if (claims.aal !== "aal2") {
            return jsonResponse({ success: false, error: "Administrator MFA verification is required." }, 403, corsHeaders);
        }

        // Privileged admin actions require a verified second factor.
const {
            data: admin,
            error: adminError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", user.id)
            .maybeSingle();

        if (
            adminError ||
            !admin ||
            admin.role !== "admin" ||
            admin.is_active !== true ||
            !admin.school_id
        ) {
            return jsonResponse({
                success: false,
                error: "Active school administrator access required."
            }, 403, corsHeaders);
        }

        // VALIDATE REQUEST

        const body = await req.json();
        const teacherId = body?.teacherId;

        const uuidPattern =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

        if (
            typeof teacherId !== "string" ||
            !uuidPattern.test(teacherId)
        ) {
            return jsonResponse({
                success: false,
                error: "A valid teacher ID is required."
            }, 400, corsHeaders);
        }

        if (teacherId === user.id) {
            return jsonResponse({
                success: false,
                error: "You cannot deactivate your own account."
            }, 400, corsHeaders);
        }

        // VERIFY TEACHER PROFILE IN SAME SCHOOL

        const {
            data: teacherProfile,
            error: teacherProfileError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .maybeSingle();

        if (
            teacherProfileError ||
            !teacherProfile ||
            teacherProfile.role !== "teacher"
        ) {
            return jsonResponse({
                success: false,
                error: "Teacher not found in your school."
            }, 404, corsHeaders);
        }

        if (teacherProfile.is_active !== true) {
            return jsonResponse({
                success: false,
                error: "This teacher is already deactivated."
            }, 400, corsHeaders);
        }

        // VERIFY TEACHER RECORD

        const {
            data: teacher,
            error: teacherError
        } = await supabase
            .from("teachers")
            .select("id, full_name, is_active")
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .maybeSingle();

        if (teacherError || !teacher) {
            return jsonResponse({
                success: false,
                error: "Teacher record not found."
            }, 404, corsHeaders);
        }

        if (teacher.is_active !== true) {
            return jsonResponse({
                success: false,
                error: "This teacher is already deactivated."
            }, 400, corsHeaders);
        }

        // DEACTIVATE PROFILE FIRST
        // This immediately blocks access through the
        // current_user_school_id() RLS helper.

        const {
            error: profileUpdateError
        } = await supabase
            .from("profiles")
            .update({
                is_active: false
            })
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .eq("role", "teacher")
            .eq("is_active", true);

        if (profileUpdateError) {
            console.error(
                "PROFILE DEACTIVATION ERROR:",
                profileUpdateError
            );

            return jsonResponse({
                success: false,
                error: "Could not deactivate teacher profile."
            }, 500, corsHeaders);
        }

        // DEACTIVATE TEACHER RECORD

        const {
            data: updatedTeacher,
            error: teacherUpdateError
        } = await supabase
            .from("teachers")
            .update({
                is_active: false
            })
            .eq("id", teacherId)
            .eq("school_id", admin.school_id)
            .eq("is_active", true)
            .select("id")
            .maybeSingle();

        if (teacherUpdateError || !updatedTeacher) {
            console.error(
                "TEACHER DEACTIVATION ERROR:",
                teacherUpdateError
            );

            // Restore profile if teacher record update fails.
            await supabase
                .from("profiles")
                .update({
                    is_active: true
                })
                .eq("id", teacherId)
                .eq("school_id", admin.school_id)
                .eq("role", "teacher");

            return jsonResponse({
                success: false,
                error: "Teacher record could not be deactivated."
            }, 500, corsHeaders);
        }

        // BAN AUTH LOGIN

        const {
            error: banError
        } = await supabase.auth.admin.updateUserById(
            teacherId,
            {
                ban_duration: "876000h"
            }
        );

        if (banError) {
            console.error(
                "TEACHER AUTH BAN ERROR:",
                banError
            );

            // Database access is already blocked because
            // the profile is inactive. Report the partial
            // failure so it can be investigated.
            return jsonResponse({
                success: false,
                error:
                    "Teacher data access is deactivated, but the login ban could not be applied. Please check the Auth account."
            }, 500, corsHeaders);
        }

        return jsonResponse({
            success: true,
            message:
                "Teacher deactivated successfully. Historical records have been preserved."
        }, 200, corsHeaders);

    } catch (error) {
        console.error(
            "DELETE TEACHER FUNCTION ERROR:",
            error
        );

        return jsonResponse({
            success: false,
            error:
                error instanceof Error
                    ? error.message
                    : "Unexpected server error."
        }, 500, corsHeaders);
    }
});
