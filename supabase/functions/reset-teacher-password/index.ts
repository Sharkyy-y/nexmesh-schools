
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = [
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
];

function cors(origin: string | null) {
    const allowedOrigin =
        origin && allowedOrigins.includes(origin)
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
    data: unknown,
    status = 200,
    origin: string | null = null
) {
    return Response.json(data, {
        status,
        headers: {
            ...cors(origin),
            "Cache-Control": "no-store"
        }
    });
}

function generatePassword(): string {
    const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lowercase = "abcdefghijkmnopqrstuvwxyz";
    const digits = "23456789";
    const symbols = "!@#$%^&*()-_=+?";
    const allCharacters = uppercase + lowercase + digits + symbols;

    function randomIndex(length: number): number {
        const maxUint32 = 0x100000000;
        const limit = Math.floor(maxUint32 / length) * length;
        const random = new Uint32Array(1);
        let value: number;

        do {
            crypto.getRandomValues(random);
            value = random[0];
        } while (value >= limit);

        return value % length;
    }

    function randomCharacter(characters: string): string {
        return characters[randomIndex(characters.length)];
    }

    // Guarantee all four character groups, then fill to 20 characters.
    const characters = [
        randomCharacter(uppercase),
        randomCharacter(lowercase),
        randomCharacter(digits),
        randomCharacter(symbols)
    ];

    for (let i = 0; i < 16; i++) {
        characters.push(randomCharacter(allCharacters));
    }

    // Cryptographically shuffle the guaranteed characters into the password.
    for (let i = characters.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [characters[i], characters[j]] = [characters[j], characters[i]];
    }

    return characters.join("");
}

Deno.serve(async (req) => {
    const origin = req.headers.get("Origin");

    if (
        origin &&
        !allowedOrigins.includes(origin)
    ) {
        return jsonResponse(
            {
                success: false,
                error: "Origin not allowed."
            },
            403,
            origin
        );
    }

    if (req.method === "OPTIONS") {
        return new Response("ok", {
            headers: cors(origin)
        });
    }

    if (req.method !== "POST") {
        return jsonResponse({
            success: false,
            error: "Method not allowed."
        }, 405, origin);
    }

    try {
        // VERIFY SERVER CONFIGURATION

        const supabaseUrl =
            Deno.env.get("SUPABASE_URL");

        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            return jsonResponse({
                success: false,
                error: "Server configuration is missing."
            }, 500, origin);
        }

        const supabase = createClient(
            supabaseUrl,
            serviceRoleKey
        );

        // AUTHENTICATE ADMINISTRATOR

        const authHeader =
            req.headers.get("Authorization");

        if (!authHeader?.startsWith("Bearer ")) {
            return jsonResponse({
                success: false,
                error: "Missing authorization."
            }, 401, origin);
        }

        const token = authHeader.substring(7);

        const {
            data: { user },
            error: userError
        } = await supabase.auth.getUser(token);

        if (userError || !user) {
            return jsonResponse({
                success: false,
                error: "Invalid authentication."
            }, 401, origin);
        }

        // VERIFY ADMIN ROLE AND SCHOOL

                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return jsonResponse({ success: false, error: "Invalid authentication." }, 401, origin);
        }

        if (claims.aal !== "aal2") {
            return jsonResponse({ success: false, error: "Administrator MFA verification is required." }, 403, origin);
        }

        // Privileged admin actions require a verified second factor.
const {
            data: adminProfile,
            error: profileError
        } = await supabase
            .from("profiles")
            .select("role, school_id, is_active")
            .eq("id", user.id)
            .single();

        if (
            profileError ||
            adminProfile?.role !== "admin" ||
            adminProfile?.is_active !== true
        ) {
            return jsonResponse({
                success: false,
                error: "Admin access required."
            }, 403, origin);
        }

        if (!adminProfile.school_id) {
            return jsonResponse({
                success: false,
                error:
                    "Administrator is not assigned to a school."
            }, 403, origin);
        }

        const schoolId = adminProfile.school_id;

        // VALIDATE TEACHER ID

        const body = await req.json();

        const teacherId = body.teacherId;

        if (
            typeof teacherId !== "string" ||
            !teacherId.trim()
        ) {
            return jsonResponse({
                success: false,
                error: "Teacher ID is required."
            }, 400, origin);
        }

        // FIND TEACHER IN ADMIN'S SCHOOL

        const {
            data: teacher,
            error: teacherError
        } = await supabase
            .from("teachers")
            .select(
                "id, full_name, email, school_id"
            )
            .eq("id", teacherId.trim())
            .eq("school_id", schoolId)
            .maybeSingle();

        if (teacherError || !teacher) {
            return jsonResponse({
                success: false,
                error:
                    "Teacher could not be found in your school."
            }, 404, origin);
        }

        // VERIFY LINKED TEACHER PROFILE

        const {
            data: teacherProfile,
            error: teacherProfileError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id")
            .eq("id", teacher.id)
            .eq("role", "teacher")
            .eq("school_id", schoolId)
            .maybeSingle();

        if (
            teacherProfileError ||
            !teacherProfile
        ) {
            return jsonResponse({
                success: false,
                error:
                    "Teacher account ownership could not be verified."
            }, 403, origin);
        }

        // Issue a one-time temporary password without persisting its value.
        const temporaryPassword = generatePassword();
        const resetTime = new Date().toISOString();

        // UPDATE SUPABASE AUTH PASSWORD

        const {
            data: updatedUser,
            error: passwordError
        } = await supabase.auth.admin.updateUserById(
            teacher.id,
            {
                password: temporaryPassword
            }
        );

        if (passwordError || !updatedUser?.user) {
            console.error(
                "TEACHER PASSWORD RESET ERROR:",
                passwordError
            );

            return jsonResponse({
                success: false,
                error:
                    passwordError?.message ||
                    "Teacher password could not be reset."
            }, 400, origin);
        }

        // SAVE SECURITY METADATA

        const {
            error: metadataError
        } = await supabase
            .from("admin_account_security")
            .upsert(
                {
                    account_id: teacher.id,
                    account_type: "teacher",
                    school_id: schoolId,
                    last_password_reset_at: resetTime,
                    updated_at: resetTime
                },
                {
                    onConflict:
                        "account_id,account_type"
                }
            );

        if (metadataError) {
            console.error(
                "TEACHER RESET DATE ERROR:",
                metadataError
            );

            return jsonResponse({
                success: false,
                error:
                    "Password was changed, but the reset date could not be recorded. Contact support before issuing another reset."
            }, 500, origin);
        }

        // SUCCESS

        return jsonResponse({
            success: true,
            message:
                "Teacher password reset successfully.",
            teacher: {
                id: teacher.id,
                full_name: teacher.full_name,
                email: teacher.email,
                temporary_password: temporaryPassword
            }
        }, 200, origin);

    } catch (error) {
        console.error(
            "RESET TEACHER PASSWORD ERROR:",
            error
        );

        return jsonResponse({
            success: false,
            error: "Unexpected server error."
        }, 500, origin);
    }
});
