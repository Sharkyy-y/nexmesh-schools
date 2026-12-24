
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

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

function respond(data: unknown, status = 200, origin: string) {
    return Response.json(data, {
        status,
        headers: {
            ...corsHeaders(origin),
            "Cache-Control": "no-store, private"
        }
    });
}

Deno.serve(async (req) => {

    const origin = req.headers.get("Origin") || "";

    if (!allowedOrigins.includes(origin)) {
        return new Response("Origin not allowed.", {
            status: 403
        });
    }

    if (req.method === "OPTIONS") {
        return new Response("ok", {
            headers: corsHeaders(origin)
        });
    }

    if (req.method !== "POST") {
        return respond(
            { success: false, error: "Method not allowed." },
            405,
            origin
        );
    }

    try {

        // 1. Validate server configuration
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            return respond(
                {
                    success: false,
                    error: "Server configuration is missing."
                },
                500,
                origin
            );
        }

        // 2. Authenticate administrator
        const authHeader = req.headers.get("Authorization");

        if (!authHeader?.startsWith("Bearer ")) {
            return respond(
                {
                    success: false,
                    error: "Authentication required."
                },
                401,
                origin
            );
        }

        const supabase = createClient(
            supabaseUrl,
            serviceRoleKey
        );

        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser(
            authHeader.substring(7)
        );

        if (authError || !user) {
            return respond(
                {
                    success: false,
                    error: "Invalid authentication."
                },
                401,
                origin
            );
        }

        // 3. Verify administrator and school
                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(authHeader.substring(7));
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return respond({ success: false, error: "Invalid authentication." }, 401, origin);
        }

        if (claims.aal !== "aal2") {
            return respond({ success: false, error: "Administrator MFA verification is required." }, 403, origin);
        }

        // Privileged admin actions require a verified second factor.
const {
            data: admin,
            error: adminError
        } = await supabase
            .from("profiles")
            .select("role, school_id, is_active")
            .eq("id", user.id)
            .single();

        if (
            adminError ||
            admin?.role !== "admin" ||
            admin?.is_active !== true ||
            !admin.school_id
        ) {
            return respond(
                {
                    success: false,
                    error: "Admin access required."
                },
                403,
                origin
            );
        }

        const schoolId = admin.school_id;

        // 4. Validate student ID
        const body = await req.json();
        const studentId = body.studentId;

        if (
            typeof studentId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studentId)
        ) {
            return respond(
                {
                    success: false,
                    error: "A valid student ID is required."
                },
                400,
                origin
            );
        }

        // 5. Find student within administrator's school
        const {
            data: student,
            error: studentError
        } = await supabase
            .from("students")
            .select("id, user_id, full_name, email, is_active")
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .maybeSingle();

        if (studentError) throw studentError;

        if (!student) {
            return respond(
                {
                    success: false,
                    error: "Student not found in your school."
                },
                404,
                origin
            );
        }

        if (!student.is_active) {
            return respond(
                {
                    success: false,
                    error: "This student is already deactivated."
                },
                409,
                origin
            );
        }

        // 6. Verify linked profile before changing anything
        if (student.user_id) {

            const {
                data: studentProfile,
                error: linkedProfileError
            } = await supabase
                .from("profiles")
                .select("id, role, school_id, is_active")
                .eq("id", student.user_id)
                .eq("school_id", schoolId)
                .maybeSingle();

            if (linkedProfileError) {
                throw linkedProfileError;
            }

            if (
                !studentProfile ||
                studentProfile.role !== "student"
            ) {
                return respond(
                    {
                        success: false,
                        error: "The linked student account could not be verified."
                    },
                    409,
                    origin
                );
            }

            // 7. Deactivate the linked profile
            const {
                error: profileUpdateError
            } = await supabase
                .from("profiles")
                .update({ is_active: false })
                .eq("id", student.user_id)
                .eq("school_id", schoolId)
                .eq("role", "student");

            if (profileUpdateError) {
                throw profileUpdateError;
            }

        }

        // 8. Deactivate the student record
        const {
            data: updatedStudent,
            error: studentUpdateError
        } = await supabase
            .from("students")
            .update({ is_active: false })
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .eq("is_active", true)
            .select("id")
            .maybeSingle();

        if (studentUpdateError) {
            throw studentUpdateError;
        }

        if (!updatedStudent) {
            return respond(
                {
                    success: false,
                    error: "Student status could not be updated."
                },
                409,
                origin
            );
        }

        // 9. Restrict future authentication for linked account
        if (student.user_id) {

            const {
                error: banError
            } = await supabase.auth.admin.updateUserById(
                student.user_id,
                {
                    ban_duration: "876000h"
                }
            );

            if (banError) {
                console.error(
                    "STUDENT AUTH RESTRICTION ERROR:",
                    banError
                );

                return respond(
                    {
                        success: false,
                        error: "Student was marked inactive, but the login restriction could not be completed. Please contact the system administrator."
                    },
                    500,
                    origin
                );
            }
        }

        // 10. Return success without deleting historical records
        return respond(
            {
                success: true,
                message: "Student deactivated successfully.",
                student: {
                    id: student.id,
                    full_name: student.full_name,
                    email: student.email,
                    is_active: false
                }
            },
            200,
            origin
        );

    } catch (error) {

        console.error(
            "DEACTIVATE STUDENT ERROR:",
            error
        );

        return respond(
            {
                success: false,
                error: "Could not deactivate student."
            },
            500,
            origin
        );
    }
});
