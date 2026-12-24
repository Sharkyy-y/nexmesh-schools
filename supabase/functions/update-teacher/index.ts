
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

function getCorsHeaders(origin: string) {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function jsonResponse(
    data: unknown,
    status: number,
    headers: Record<string, string>
) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...headers,
            "Content-Type": "application/json"
        }
    });
}

Deno.serve(async (req: Request) => {
    const origin = req.headers.get("origin") || "";

    if (!allowedOrigins.has(origin)) {
        return new Response("Origin not allowed", {
            status: 403
        });
    }

    const corsHeaders = getCorsHeaders(origin);

    if (req.method === "OPTIONS") {
        return new Response("ok", {
            headers: corsHeaders
        });
    }

    if (req.method !== "POST") {
        return jsonResponse(
            { error: "Method not allowed." },
            405,
            corsHeaders
        );
    }

    try {
        // ==========================================
        // SERVER CONFIGURATION
        // ==========================================

        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            throw new Error("Server configuration is incomplete.");
        }

        const supabaseAdmin = createClient(
            supabaseUrl,
            serviceRoleKey,
            {
                auth: {
                    autoRefreshToken: false,
                    persistSession: false
                }
            }
        );

        // ==========================================
        // AUTHENTICATION
        // ==========================================

        const authHeader = req.headers.get("Authorization");

        if (!authHeader?.startsWith("Bearer ")) {
            return jsonResponse(
                { error: "Authentication required." },
                401,
                corsHeaders
            );
        }

        const token = authHeader.substring(7).trim();

        const {
            data: { user },
            error: userError
        } = await supabaseAdmin.auth.getUser(token);

        if (userError || !user) {
            return jsonResponse(
                { error: "Your session is invalid or expired." },
                401,
                corsHeaders
            );
        }

        // ==========================================
        // VERIFY ACTIVE ADMIN AND SCHOOL
        // ==========================================

                        const { data: claimsData, error: claimsError } =
            await supabaseAdmin.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return jsonResponse({ error: "Your session is invalid or expired." }, 401, corsHeaders);
        }

        if (claims.aal !== "aal2") {
            return jsonResponse({ error: "Administrator MFA verification is required." }, 403, corsHeaders);
        }

        // Privileged admin actions require a verified second factor.
const {
            data: adminProfile,
            error: adminError
        } = await supabaseAdmin
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", user.id)
            .maybeSingle();

        if (adminError) {
            console.error(adminError.message);

            return jsonResponse(
                { error: "Could not verify administrator account." },
                500,
                corsHeaders
            );
        }

        if (!adminProfile || adminProfile.role !== "admin") {
            return jsonResponse(
                { error: "Administrator access required." },
                403,
                corsHeaders
            );
        }

        if (adminProfile.is_active !== true) {
            return jsonResponse(
                { error: "Your administrator account is deactivated." },
                403,
                corsHeaders
            );
        }

        if (!adminProfile.school_id) {
            return jsonResponse(
                { error: "Administrator school could not be verified." },
                403,
                corsHeaders
            );
        }

        const schoolId = adminProfile.school_id;

        // ==========================================
        // READ REQUEST
        // ==========================================

        let body: {
            teacherId?: string;
            full_name?: string;
            email?: string;
            phone?: string | null;
            gender?: string | null;
            date_of_birth?: string | null;
            address?: string | null;
        };

        try {
            body = await req.json();
        } catch {
            return jsonResponse(
                { error: "Invalid request body." },
                400,
                corsHeaders
            );
        }

        const teacherId = body.teacherId?.trim();
        const fullName = body.full_name?.trim();
        const email = body.email?.trim().toLowerCase();

        if (
            !teacherId ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(teacherId)
        ) {
            return jsonResponse(
                { error: "Invalid teacher account ID." },
                400,
                corsHeaders
            );
        }

        if (!fullName || fullName.length > 120) {
            return jsonResponse(
                { error: "Enter a valid teacher name." },
                400,
                corsHeaders
            );
        }

        if (
            !email ||
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return jsonResponse(
                { error: "Enter a valid teacher email address." },
                400,
                corsHeaders
            );
        }

        const phone = body.phone?.trim() || null;
        const gender = body.gender?.trim() || null;
        const dateOfBirth = body.date_of_birth?.trim() || null;
        const address = body.address?.trim() || null;

        if (phone && phone.length > 30) {
            return jsonResponse(
                { error: "Phone number is too long." },
                400,
                corsHeaders
            );
        }

        if (gender && gender.length > 30) {
            return jsonResponse(
                { error: "Gender value is too long." },
                400,
                corsHeaders
            );
        }

        if (address && address.length > 500) {
            return jsonResponse(
                { error: "Address is too long." },
                400,
                corsHeaders
            );
        }

        // ==========================================
        // VERIFY ACTIVE TEACHER IN THIS SCHOOL
        // ==========================================

        const {
            data: teacherProfile,
            error: teacherProfileError
        } = await supabaseAdmin
            .from("profiles")
            .select("id, role, school_id, is_active, full_name, email")
            .eq("id", teacherId)
            .eq("role", "teacher")
            .eq("school_id", schoolId)
            .maybeSingle();

        if (teacherProfileError) {
            console.error(teacherProfileError.message);

            return jsonResponse(
                { error: "Could not verify teacher account." },
                500,
                corsHeaders
            );
        }

        if (!teacherProfile) {
            return jsonResponse(
                { error: "Teacher account not found in your school." },
                404,
                corsHeaders
            );
        }

        if (teacherProfile.is_active !== true) {
            return jsonResponse(
                { error: "This teacher account is deactivated and cannot be edited." },
                403,
                corsHeaders
            );
        }

        // ==========================================
        // VERIFY TEACHER RECORD
        // ==========================================

        const {
            data: teacherRecord,
            error: teacherLookupError
        } = await supabaseAdmin
            .from("teachers")
            .select(`
                id,
                full_name,
                email,
                phone,
                gender,
                date_of_birth,
                address
            `)
            .eq("id", teacherId)
            .eq("school_id", schoolId)
            .maybeSingle();

        if (teacherLookupError) {
            console.error(teacherLookupError.message);

            return jsonResponse(
                { error: "Could not verify teacher record." },
                500,
                corsHeaders
            );
        }

        if (!teacherRecord) {
            return jsonResponse(
                { error: "Teacher record not found in your school." },
                404,
                corsHeaders
            );
        }

        // ==========================================
        // UPDATE AUTH EMAIL
        // ==========================================

        const {
            data: { user: teacherAuthUser },
            error: teacherAuthLookupError
        } = await supabaseAdmin.auth.admin.getUserById(teacherId);

        if (teacherAuthLookupError || !teacherAuthUser) {
            console.error(
                "TEACHER AUTH LOOKUP ERROR:",
                teacherAuthLookupError?.message
            );

            return jsonResponse(
                { error: "Could not verify the teacher's authentication account." },
                500,
                corsHeaders
            );
        }

        // Preserve the teacher's previous Auth email, not the administrator's.
        const oldAuthEmail =
            teacherAuthUser.email || teacherProfile.email;

        const {
            error: authUpdateError
        } = await supabaseAdmin.auth.admin.updateUserById(
            teacherId,
            {
                email
            }
        );

        if (authUpdateError) {
            console.error(authUpdateError.message);

            return jsonResponse(
                { error: "Could not update teacher authentication email." },
                400,
                corsHeaders
            );
        }

        // ==========================================
        // UPDATE PROFILE
        // ==========================================

        const {
            data: updatedProfile,
            error: profileUpdateError
        } = await supabaseAdmin
            .from("profiles")
            .update({
                full_name: fullName,
                email
            })
            .eq("id", teacherId)
            .eq("role", "teacher")
            .eq("is_active", true)
            .eq("school_id", schoolId)
            .select("id")
            .maybeSingle();

        if (profileUpdateError || !updatedProfile) {
            console.error(
                "Profile update failed:",
                profileUpdateError?.message
            );

            // Attempt to restore the previous authentication email.
            if (oldAuthEmail) {
                const { error: rollbackError } =
                    await supabaseAdmin.auth.admin.updateUserById(
                        teacherId,
                        { email: oldAuthEmail }
                    );

                if (rollbackError) {
                    console.error(
                        "Authentication email rollback failed:",
                        rollbackError.message
                    );
                }
            }

            return jsonResponse(
                { error: "Could not update teacher profile." },
                500,
                corsHeaders
            );
        }

        // ==========================================
        // UPDATE TEACHER RECORD
        // ==========================================

        const {
            data: updatedTeacher,
            error: teacherUpdateError
        } = await supabaseAdmin
            .from("teachers")
            .update({
                full_name: fullName,
                email,
                phone,
                gender,
                date_of_birth: dateOfBirth,
                address
            })
            .eq("id", teacherId)
            .eq("school_id", schoolId)
            .select("id")
            .maybeSingle();

        if (teacherUpdateError || !updatedTeacher) {
            console.error(
                "Teacher record update failed:",
                teacherUpdateError?.message
            );

            // Restore the previous profile values.
            const { error: profileRollbackError } =
                await supabaseAdmin
                    .from("profiles")
                    .update({
                        full_name: teacherProfile.full_name,
                        email: teacherProfile.email
                    })
                    .eq("id", teacherId)
                    .eq("school_id", schoolId);

            if (profileRollbackError) {
                console.error(
                    "Profile rollback failed:",
                    profileRollbackError.message
                );
            }

            // Restore the previous authentication email.
            if (oldAuthEmail) {
                const { error: authRollbackError } =
                    await supabaseAdmin.auth.admin.updateUserById(
                        teacherId,
                        { email: oldAuthEmail }
                    );

                if (authRollbackError) {
                    console.error(
                        "Authentication rollback failed:",
                        authRollbackError.message
                    );
                }
            }

            return jsonResponse(
                { error: "Could not update teacher record." },
                500,
                corsHeaders
            );
        }

        // ==========================================
        // SUCCESS
        // ==========================================

        return jsonResponse(
            {
                success: true,
                message: "Teacher details updated successfully."
            },
            200,
            corsHeaders
        );

    } catch (error) {
        console.error(
            "UPDATE TEACHER ERROR:",
            error instanceof Error ? error.message : "Unknown error"
        );

        return jsonResponse(
            { error: "An unexpected server error occurred." },
            500,
            corsHeaders
        );
    }
});
