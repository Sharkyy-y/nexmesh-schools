import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

function headersFor(origin: string) {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function respond(
    body: Record<string, unknown>,
    status: number,
    headers: Record<string, string>
) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...headers,
            "Content-Type": "application/json",
            "Cache-Control": "no-store, private"
        }
    });
}

Deno.serve(async (req: Request) => {
    const origin = req.headers.get("origin") || "";

    if (!allowedOrigins.has(origin)) {
        return new Response("Origin not allowed.", { status: 403 });
    }

    const headers = headersFor(origin);

    if (req.method === "OPTIONS") {
        return new Response("ok", { headers });
    }

    if (req.method !== "POST") {
        return respond(
            { success: false, error: "Method not allowed." },
            405,
            headers
        );
    }

    try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            return respond(
                { success: false, error: "Server configuration is incomplete." },
                500,
                headers
            );
        }

        const authorization = req.headers.get("Authorization");

        if (!authorization?.startsWith("Bearer ")) {
            return respond(
                { success: false, error: "Authentication required." },
                401,
                headers
            );
        }

        const token = authorization.slice(7).trim();
        const supabase = createClient(supabaseUrl, serviceRoleKey, {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            }
        });

        const {
            data: { user },
            error: userError
        } = await supabase.auth.getUser(token);

        if (userError || !user) {
            return respond(
                { success: false, error: "Your session is invalid or expired." },
                401,
                headers
            );
        }

        const {
            data: claimsData,
            error: claimsError
        } = await supabase.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return respond(
                { success: false, error: "Your session is invalid or expired." },
                401,
                headers
            );
        }

        if (claims.aal !== "aal2") {
            return respond(
                { success: false, error: "Administrator MFA verification is required." },
                403,
                headers
            );
        }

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
            return respond(
                { success: false, error: "Active administrator access is required." },
                403,
                headers
            );
        }

        let body: { studentId?: string };

        try {
            body = await req.json();
        } catch {
            return respond(
                { success: false, error: "Invalid request body." },
                400,
                headers
            );
        }

        const studentId = body.studentId?.trim() || "";

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studentId)) {
            return respond(
                { success: false, error: "A valid student ID is required." },
                400,
                headers
            );
        }

        const schoolId = admin.school_id;

        const {
            data: student,
            error: studentError
        } = await supabase
            .from("students")
            .select("id, full_name, user_id, school_id, is_active")
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .maybeSingle();

        if (studentError || !student) {
            return respond(
                { success: false, error: "Student not found in your school." },
                404,
                headers
            );
        }

        if (!student.user_id) {
            const {
                data: restoredStudent,
                error: restoreError
            } = await supabase
                .from("students")
                .update({ is_active: true })
                .eq("id", studentId)
                .eq("school_id", schoolId)
                .select("id")
                .maybeSingle();

            if (restoreError || !restoredStudent) {
                console.error(
                    "STUDENT RECORD REACTIVATION ERROR:",
                    restoreError?.message
                );

                return respond(
                    { success: false, error: "Could not reactivate this student record." },
                    500,
                    headers
                );
            }

            return respond(
                {
                    success: true,
                    message: "Student record reactivated. A login can now be created if needed."
                },
                200,
                headers
            );
        }

        const {
            data: studentProfile,
            error: profileError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", student.user_id)
            .eq("role", "student")
            .eq("school_id", schoolId)
            .maybeSingle();

        if (profileError || !studentProfile) {
            console.error(
                "STUDENT PROFILE VERIFICATION ERROR:",
                profileError?.message
            );

            return respond(
                { success: false, error: "Student account ownership could not be verified." },
                409,
                headers
            );
        }

        const {
            data: authLookup,
            error: authLookupError
        } = await supabase.auth.admin.getUserById(student.user_id);

        if (authLookupError || !authLookup.user) {
            console.error(
                "STUDENT AUTH VERIFICATION ERROR:",
                authLookupError?.message
            );

            return respond(
                { success: false, error: "The linked student login could not be verified." },
                409,
                headers
            );
        }

        const originalStudentActive = student.is_active === true;
        const originalProfileActive = studentProfile.is_active === true;

        const {
            data: restoredProfile,
            error: profileUpdateError
        } = await supabase
            .from("profiles")
            .update({ is_active: true })
            .eq("id", student.user_id)
            .eq("role", "student")
            .eq("school_id", schoolId)
            .select("id")
            .maybeSingle();

        if (profileUpdateError || !restoredProfile) {
            console.error(
                "STUDENT PROFILE REACTIVATION ERROR:",
                profileUpdateError?.message
            );

            return respond(
                { success: false, error: "Could not reactivate the student profile." },
                500,
                headers
            );
        }

        const {
            data: restoredStudent,
            error: studentUpdateError
        } = await supabase
            .from("students")
            .update({ is_active: true })
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .select("id")
            .maybeSingle();

        if (studentUpdateError || !restoredStudent) {
            await supabase
                .from("profiles")
                .update({ is_active: originalProfileActive })
                .eq("id", student.user_id)
                .eq("role", "student")
                .eq("school_id", schoolId);

            console.error(
                "STUDENT RECORD REACTIVATION ERROR:",
                studentUpdateError?.message
            );

            return respond(
                { success: false, error: "Could not reactivate the student record." },
                500,
                headers
            );
        }

        const {
            error: unbanError
        } = await supabase.auth.admin.updateUserById(
            student.user_id,
            { ban_duration: "none" }
        );

        if (unbanError) {
            const rollbackResults = await Promise.all([
                supabase
                    .from("students")
                    .update({ is_active: originalStudentActive })
                    .eq("id", studentId)
                    .eq("school_id", schoolId),

                supabase
                    .from("profiles")
                    .update({ is_active: originalProfileActive })
                    .eq("id", student.user_id)
                    .eq("role", "student")
                    .eq("school_id", schoolId)
            ]);

            rollbackResults.forEach((result, index) => {
                if (result.error) {
                    console.error(
                        `STUDENT REACTIVATION ROLLBACK ERROR ${index + 1}:`,
                        result.error.message
                    );
                }
            });

            console.error("STUDENT AUTH UNBAN ERROR:", unbanError.message);

            return respond(
                { success: false, error: "Student data was not reactivated because the login restriction could not be removed." },
                500,
                headers
            );
        }

        return respond(
            {
                success: true,
                message: "Student reactivated successfully. Login access has been restored."
            },
            200,
            headers
        );

    } catch (error) {
        console.error(
            "REACTIVATE STUDENT ERROR:",
            error instanceof Error ? error.message : "Unknown error"
        );

        return respond(
            { success: false, error: "An unexpected server error occurred." },
            500,
            headersFor(req.headers.get("origin") || "https://sharkyy-y.github.io")
        );
    }
});
