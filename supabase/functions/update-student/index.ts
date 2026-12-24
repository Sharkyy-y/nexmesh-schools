import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

function corsHeaders(origin: string) {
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
            "Content-Type": "application/json",
            "Cache-Control": "no-store, private"
        }
    });
}

function isValidDate(value: string | null): boolean {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}

Deno.serve(async (req: Request) => {
    const origin = req.headers.get("origin") || "";

    if (!allowedOrigins.has(origin)) {
        return new Response("Origin not allowed.", { status: 403 });
    }

    const headers = corsHeaders(origin);

    if (req.method === "OPTIONS") {
        return new Response("ok", { headers });
    }

    if (req.method !== "POST") {
        return jsonResponse(
            { success: false, error: "Method not allowed." },
            405,
            headers
        );
    }

    try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            return jsonResponse(
                { success: false, error: "Server configuration is incomplete." },
                500,
                headers
            );
        }

        const authorization = req.headers.get("Authorization");

        if (!authorization?.startsWith("Bearer ")) {
            return jsonResponse(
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
            return jsonResponse(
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
            return jsonResponse(
                { success: false, error: "Your session is invalid or expired." },
                401,
                headers
            );
        }

        if (claims.aal !== "aal2") {
            return jsonResponse(
                { success: false, error: "Administrator MFA verification is required." },
                403,
                headers
            );
        }

        const {
            data: adminProfile,
            error: adminError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", user.id)
            .maybeSingle();

        if (
            adminError ||
            !adminProfile ||
            adminProfile.role !== "admin" ||
            adminProfile.is_active !== true ||
            !adminProfile.school_id
        ) {
            return jsonResponse(
                { success: false, error: "Active administrator access is required." },
                403,
                headers
            );
        }

        let body: Record<string, unknown>;

        try {
            body = await req.json();
        } catch {
            return jsonResponse(
                { success: false, error: "Invalid request body." },
                400,
                headers
            );
        }

        const studentId = typeof body.studentId === "string"
            ? body.studentId.trim()
            : "";

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studentId)) {
            return jsonResponse(
                { success: false, error: "A valid student ID is required." },
                400,
                headers
            );
        }

        const fullName = typeof body.full_name === "string"
            ? body.full_name.trim()
            : "";
        const admissionNumber = typeof body.admission_number === "string"
            ? body.admission_number.trim()
            : "";
        const className = typeof body.class_name === "string"
            ? body.class_name.trim()
            : "";
        const email = typeof body.email === "string"
            ? body.email.trim().toLowerCase()
            : "";
        const phone = typeof body.phone === "string"
            ? body.phone.trim() || null
            : null;
        const gender = typeof body.gender === "string"
            ? body.gender.trim() || null
            : null;
        const dateOfBirth = typeof body.date_of_birth === "string"
            ? body.date_of_birth.trim() || null
            : null;
        const guardianName = typeof body.guardian_name === "string"
            ? body.guardian_name.trim() || null
            : null;
        const guardianPhone = typeof body.guardian_phone === "string"
            ? body.guardian_phone.trim() || null
            : null;
        const address = typeof body.address === "string"
            ? body.address.trim() || null
            : null;

        if (!fullName || fullName.length > 120) {
            return jsonResponse(
                { success: false, error: "Enter a valid student name." },
                400,
                headers
            );
        }

        if (!admissionNumber || admissionNumber.length > 50) {
            return jsonResponse(
                { success: false, error: "Enter a valid admission number." },
                400,
                headers
            );
        }

        if (!className || className.length > 50) {
            return jsonResponse(
                { success: false, error: "Enter a valid class name." },
                400,
                headers
            );
        }

        if (
            !email ||
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return jsonResponse(
                { success: false, error: "Enter a valid student email address." },
                400,
                headers
            );
        }

        if (
            (phone && phone.length > 30) ||
            (gender && gender.length > 30) ||
            (guardianName && guardianName.length > 120) ||
            (guardianPhone && guardianPhone.length > 30) ||
            (address && address.length > 500) ||
            !isValidDate(dateOfBirth)
        ) {
            return jsonResponse(
                { success: false, error: "One or more student details are invalid or too long." },
                400,
                headers
            );
        }

        const schoolId = adminProfile.school_id;

        const {
            data: student,
            error: studentError
        } = await supabase
            .from("students")
            .select("id, user_id, school_id, full_name, email, is_active")
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .maybeSingle();

        if (studentError) {
            console.error("STUDENT LOOKUP ERROR:", studentError.message);
            return jsonResponse(
                { success: false, error: "Could not verify the student record." },
                500,
                headers
            );
        }

        if (!student) {
            return jsonResponse(
                { success: false, error: "Student not found in your school." },
                404,
                headers
            );
        }

        let oldAuthEmail: string | null = null;
        let oldProfileName: string | null = null;
        let oldProfileEmail: string | null = null;
        let authEmailChanged = false;
        let profileChanged = false;

        if (student.user_id) {
            const {
                data: studentProfile,
                error: studentProfileError
            } = await supabase
                .from("profiles")
                .select("id, role, school_id, full_name, email")
                .eq("id", student.user_id)
                .eq("role", "student")
                .eq("school_id", schoolId)
                .maybeSingle();

            if (studentProfileError || !studentProfile) {
                console.error(
                    "STUDENT PROFILE LOOKUP ERROR:",
                    studentProfileError?.message
                );

                return jsonResponse(
                    { success: false, error: "Student account ownership could not be verified." },
                    403,
                    headers
                );
            }

            const {
                data: authLookup,
                error: authLookupError
            } = await supabase.auth.admin.getUserById(student.user_id);

            if (authLookupError || !authLookup.user) {
                console.error(
                    "STUDENT AUTH LOOKUP ERROR:",
                    authLookupError?.message
                );

                return jsonResponse(
                    { success: false, error: "Student authentication account could not be verified." },
                    500,
                    headers
                );
            }

            oldAuthEmail = authLookup.user.email || studentProfile.email;
            oldProfileName = studentProfile.full_name;
            oldProfileEmail = studentProfile.email;

            if (
                oldAuthEmail &&
                oldAuthEmail.toLowerCase() !== email.toLowerCase()
            ) {
                const {
                    error: authUpdateError
                } = await supabase.auth.admin.updateUserById(
                    student.user_id,
                    { email }
                );

                if (authUpdateError) {
                    console.error(
                        "STUDENT AUTH EMAIL UPDATE ERROR:",
                        authUpdateError.message
                    );

                    return jsonResponse(
                        { success: false, error: "Could not update the student's login email." },
                        400,
                        headers
                    );
                }

                authEmailChanged = true;
            }

            const {
                data: updatedProfile,
                error: profileUpdateError
            } = await supabase
                .from("profiles")
                .update({
                    full_name: fullName,
                    email
                })
                .eq("id", student.user_id)
                .eq("role", "student")
                .eq("school_id", schoolId)
                .select("id")
                .maybeSingle();

            if (profileUpdateError || !updatedProfile) {
                console.error(
                    "STUDENT PROFILE UPDATE ERROR:",
                    profileUpdateError?.message
                );

                if (authEmailChanged && oldAuthEmail) {
                    const { error: rollbackError } =
                        await supabase.auth.admin.updateUserById(
                            student.user_id,
                            { email: oldAuthEmail }
                        );

                    if (rollbackError) {
                        console.error(
                            "STUDENT AUTH EMAIL ROLLBACK ERROR:",
                            rollbackError.message
                        );
                    }
                }

                return jsonResponse(
                    { success: false, error: "Could not update the student account profile." },
                    500,
                    headers
                );
            }

            profileChanged = true;
        }

        const {
            data: updatedStudent,
            error: updateError
        } = await supabase
            .from("students")
            .update({
                full_name: fullName,
                admission_number: admissionNumber,
                class_name: className,
                email,
                phone,
                gender,
                date_of_birth: dateOfBirth,
                guardian_name: guardianName,
                guardian_phone: guardianPhone,
                address
            })
            .eq("id", studentId)
            .eq("school_id", schoolId)
            .select("id")
            .maybeSingle();

        if (updateError || !updatedStudent) {
            console.error("STUDENT RECORD UPDATE ERROR:", updateError?.message);

            if (profileChanged && student.user_id) {
                const { error: profileRollbackError } = await supabase
                    .from("profiles")
                    .update({
                        full_name: oldProfileName,
                        email: oldProfileEmail
                    })
                    .eq("id", student.user_id)
                    .eq("role", "student")
                    .eq("school_id", schoolId);

                if (profileRollbackError) {
                    console.error(
                        "STUDENT PROFILE ROLLBACK ERROR:",
                        profileRollbackError.message
                    );
                }
            }

            if (authEmailChanged && student.user_id && oldAuthEmail) {
                const { error: authRollbackError } =
                    await supabase.auth.admin.updateUserById(
                        student.user_id,
                        { email: oldAuthEmail }
                    );

                if (authRollbackError) {
                    console.error(
                        "STUDENT AUTH EMAIL ROLLBACK ERROR:",
                        authRollbackError.message
                    );
                }
            }

            if (updateError?.code === "23505") {
                return jsonResponse(
                    { success: false, error: "That admission number or email is already in use in this school." },
                    409,
                    headers
                );
            }

            return jsonResponse(
                { success: false, error: "Could not update the student record." },
                500,
                headers
            );
        }

        return jsonResponse(
            {
                success: true,
                message: "Student details updated successfully."
            },
            200,
            headers
        );

    } catch (error) {
        console.error(
            "UPDATE STUDENT ERROR:",
            error instanceof Error ? error.message : "Unknown error"
        );

        return jsonResponse(
            { success: false, error: "An unexpected server error occurred." },
            500,
            corsHeaders(req.headers.get("origin") || "https://sharkyy-y.github.io")
        );
    }
});
