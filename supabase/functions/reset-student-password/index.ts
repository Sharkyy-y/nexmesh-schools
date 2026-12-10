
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
    const letters =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const digits = "0123456789";

    function randomChar(characters: string): string {
        const array = new Uint32Array(1);

        const limit =
            Math.floor(4294967296 / characters.length) *
            characters.length;

        let value: number;

        do {
            crypto.getRandomValues(array);
            value = array[0];
        } while (value >= limit);

        return characters[value % characters.length];
    }

    let password = "";

    for (let i = 0; i < 3; i++) {
        password += randomChar(letters);
    }

    for (let i = 0; i < 5; i++) {
        password += randomChar(digits);
    }

    return password + "!";
}

function base64ToBytes(value: string) {
    return Uint8Array.from(
        atob(value),
        character => character.charCodeAt(0)
    );
}

function bytesToBase64(bytes: Uint8Array) {
    return btoa(
        Array.from(bytes)
            .map(byte => String.fromCharCode(byte))
            .join("")
    );
}

function toCryptoBuffer(bytes: Uint8Array): ArrayBuffer {
    // Copy bytes into an ArrayBuffer-backed view for strict Web Crypto typings.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
}

async function encryptPassword(
    password: string,
    accountId: string,
    accountType: string
) {
    const secret = Deno.env.get("PASSWORD_VAULT_KEY");

    if (!secret) {
        throw new Error("Password vault key is missing.");
    }

    const rawKey = base64ToBytes(secret);

    if (rawKey.length !== 32) {
        throw new Error("Invalid password vault key.");
    }

    const key = await crypto.subtle.importKey(
        "raw",
        toCryptoBuffer(rawKey),
        "AES-GCM",
        false,
        ["encrypt"]
    );

    const iv = crypto.getRandomValues(
        new Uint8Array(12)
    );

    const additionalData = new TextEncoder().encode(
        `${accountType}:${accountId}`
    );

    const encrypted = await crypto.subtle.encrypt(
        {
            name: "AES-GCM",
            iv: toCryptoBuffer(iv),
            additionalData: toCryptoBuffer(additionalData)
        },
        key,
        toCryptoBuffer(new TextEncoder().encode(password))
    );

    return {
        encrypted_password: bytesToBase64(
            new Uint8Array(encrypted)
        ),
        encryption_iv: bytesToBase64(iv)
    };
}

Deno.serve(async (req) => {
    const origin = req.headers.get("Origin");

    if (
        origin &&
        !allowedOrigins.includes(origin)
    ) {
        return jsonResponse(
            { error: "Origin not allowed." },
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
        return jsonResponse(
            { error: "Method not allowed." },
            405,
            origin
        );
    }

    try {
        // VERIFY AUTHENTICATION

        const authHeader =
            req.headers.get("Authorization");

        if (!authHeader?.startsWith("Bearer ")) {
            return jsonResponse(
                { error: "Not authenticated." },
                401,
                origin
            );
        }

        const supabaseUrl =
            Deno.env.get("SUPABASE_URL");

        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            return jsonResponse(
                { error: "Server configuration is missing." },
                500,
                origin
            );
        }

        if (!Deno.env.get("PASSWORD_VAULT_KEY")) {
            return jsonResponse(
                { error: "Password vault configuration is missing." },
                500,
                origin
            );
        }

        const adminClient = createClient(
            supabaseUrl,
            serviceRoleKey
        );

        const token = authHeader.substring(7);

        const {
            data: { user },
            error: userError
        } = await adminClient.auth.getUser(token);

        if (userError || !user) {
            return jsonResponse(
                { error: "Invalid authentication." },
                401,
                origin
            );
        }

        // VERIFY ADMIN ROLE AND SCHOOL

        const {
            data: adminProfile,
            error: profileError
        } = await adminClient
            .from("profiles")
            .select("role, school_id, is_active")
            .eq("id", user.id)
            .single();

        if (
            profileError ||
            adminProfile?.role !== "admin" ||
            adminProfile?.is_active !== true
        ) {
            return jsonResponse(
                { error: "Admin access required." },
                403,
                origin
            );
        }

        if (!adminProfile.school_id) {
            return jsonResponse(
                {
                    error:
                        "Administrator is not assigned to a school."
                },
                403,
                origin
            );
        }

        const schoolId = adminProfile.school_id;

        // VALIDATE REQUEST

        const body = await req.json();

        const studentId = body.studentId;

        if (
            typeof studentId !== "string" ||
            !studentId.trim()
        ) {
            return jsonResponse(
                { error: "Student ID is required." },
                400,
                origin
            );
        }

        // FIND STUDENT IN ADMIN'S SCHOOL

        const {
            data: student,
            error: studentError
        } = await adminClient
            .from("students")
            .select(
                "id, user_id, full_name, email, school_id"
            )
            .eq("id", studentId.trim())
            .eq("school_id", schoolId)
            .maybeSingle();

        if (studentError || !student) {
            return jsonResponse(
                {
                    error:
                        "Student could not be found in your school."
                },
                404,
                origin
            );
        }

        if (!student.user_id) {
            return jsonResponse(
                {
                    error:
                        "This student does not have a login account yet."
                },
                400,
                origin
            );
        }

        // VERIFY STUDENT PROFILE OWNERSHIP

        const {
            data: studentProfile,
            error: studentProfileError
        } = await adminClient
            .from("profiles")
            .select("id, role, school_id")
            .eq("id", student.user_id)
            .eq("role", "student")
            .eq("school_id", schoolId)
            .maybeSingle();

        if (
            studentProfileError ||
            !studentProfile
        ) {
            return jsonResponse(
                {
                    error:
                        "Student account ownership could not be verified."
                },
                403,
                origin
            );
        }

        // GENERATE AND ENCRYPT PASSWORD

        const temporaryPassword = generatePassword();

        const encrypted = await encryptPassword(
            temporaryPassword,
            student.id,
            "student"
        );

        const resetTime = new Date().toISOString();

        // UPDATE AUTH PASSWORD

        const {
            data: updatedUser,
            error: passwordError
        } = await adminClient.auth.admin.updateUserById(
            student.user_id,
            {
                password: temporaryPassword
            }
        );

        if (passwordError || !updatedUser?.user) {
            console.error(
                "PASSWORD RESET ERROR:",
                passwordError
            );

            return jsonResponse(
                {
                    error:
                        passwordError?.message ||
                        "Password could not be reset."
                },
                400,
                origin
            );
        }

        // SAVE ENCRYPTED PASSWORD

        const {
            error: vaultError
        } = await adminClient
            .from("admin_password_vault")
            .upsert(
                {
                    account_id: student.id,
                    account_type: "student",
                    school_id: schoolId,
                    encrypted_password:
                        encrypted.encrypted_password,
                    encryption_iv:
                        encrypted.encryption_iv,
                    key_version: 1,
                    updated_at: resetTime
                },
                {
                    onConflict:
                        "account_id,account_type"
                }
            );

        if (vaultError) {
            console.error(
                "PASSWORD VAULT ERROR:",
                vaultError
            );

            return jsonResponse(
                {
                    error:
                        "The password changed, but encrypted storage failed. Contact the administrator immediately."
                },
                500,
                origin
            );
        }

        // SAVE SECURITY METADATA

        const {
            error: metadataError
        } = await adminClient
            .from("admin_account_security")
            .upsert(
                {
                    account_id: student.id,
                    account_type: "student",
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
                "RESET DATE ERROR:",
                metadataError
            );

            return jsonResponse(
                {
                    error:
                        "Password changed and encrypted password saved, but reset date recording failed."
                },
                500,
                origin
            );
        }

        // SUCCESS

        return jsonResponse(
            {
                success: true,
                message:
                    "Student password reset successfully.",
                student: {
                    id: student.id,
                    full_name: student.full_name,
                    email: student.email,
                    temporary_password: temporaryPassword
                }
            },
            200,
            origin
        );

    } catch (error) {
        console.error(
            "FUNCTION ERROR:",
            error
        );

        return jsonResponse(
            {
                error:
                    "An unexpected server error occurred."
            },
            500,
            req.headers.get("Origin")
        );
    }
});
