
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = [
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
];

function cors(origin: string) {
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
            "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin"
    };
}

function respond(data: unknown, status: number, origin: string) {
    return Response.json(data, {
        status,
        headers: {
            ...cors(origin),
            "Cache-Control": "no-store"
        }
    });
}

function bytesToBase64(bytes: Uint8Array): string {
    return btoa(
        Array.from(bytes)
            .map(byte => String.fromCharCode(byte))
            .join("")
    );
}

function generatePassword(): string {
    const characters =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

    const array = new Uint32Array(16);
    crypto.getRandomValues(array);

    let password = "";

    for (const value of array) {
        password += characters[value % characters.length];
    }

    return password + "!";
}

function toCryptoBuffer(bytes: Uint8Array): ArrayBuffer {
    // Copy bytes into an ArrayBuffer-backed view for strict Web Crypto typings.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
}

async function encryptPassword(
    password: string,
    teacherId: string
) {
    const secret = Deno.env.get("PASSWORD_VAULT_KEY");

    if (!secret) {
        throw new Error("Password vault key is missing.");
    }

    const keyBytes = Uint8Array.from(
        atob(secret),
        character => character.charCodeAt(0)
    );

    if (keyBytes.length !== 32) {
        throw new Error("Invalid encryption key.");
    }

    const key = await crypto.subtle.importKey(
        "raw",
        toCryptoBuffer(keyBytes),
        { name: "AES-GCM" },
        false,
        ["encrypt"]
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));

    const additionalData = new TextEncoder().encode(
        `teacher:${teacherId}`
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
    const origin = req.headers.get("Origin") || "";

    if (!allowedOrigins.includes(origin)) {
        return new Response("Origin not allowed.", {
            status: 403
        });
    }

    if (req.method === "OPTIONS") {
        return new Response("ok", {
            headers: cors(origin)
        });
    }

    if (req.method !== "POST") {
        return respond(
            { success: false, error: "Method not allowed." },
            405,
            origin
        );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey =
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
        return respond(
            {
                success: false,
                error: "Supabase server configuration is missing."
            },
            500,
            origin
        );
    }

    if (!Deno.env.get("PASSWORD_VAULT_KEY")) {
        return respond(
            {
                success: false,
                error: "Password vault configuration is missing."
            },
            500,
            origin
        );
    }

    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
        return respond(
            {
                success: false,
                error: "Missing or invalid authorization."
            },
            401,
            origin
        );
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

    let teacherId: string | null = null;

    try {
        // VERIFY AUTHENTICATED USER

        const token = authHeader.substring(7);

        const {
            data: { user },
            error: userError
        } = await supabaseAdmin.auth.getUser(token);

        if (userError || !user) {
            return respond(
                { success: false, error: "Unauthorized." },
                401,
                origin
            );
        }

        // VERIFY ADMIN ROLE AND SCHOOL

        const {
            data: adminProfile,
            error: adminProfileError
        } = await supabaseAdmin
            .from("profiles")
            .select("role, school_id, is_active")
            .eq("id", user.id)
            .single();

        if (
            adminProfileError ||
            adminProfile?.role !== "admin" ||
            adminProfile?.is_active !== true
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

        if (!adminProfile.school_id) {
            return respond(
                {
                    success: false,
                    error: "Administrator has no school assignment."
                },
                403,
                origin
            );
        }

        const schoolId = adminProfile.school_id;

        // VALIDATE TEACHER DETAILS

        const body = await req.json();

        const {
            full_name,
            email,
            phone,
            gender,
            date_of_birth,
            address
        } = body;

        if (
            typeof full_name !== "string" ||
            !full_name.trim() ||
            typeof email !== "string" ||
            !email.trim()
        ) {
            return respond(
                {
                    success: false,
                    error: "Full name and email are required."
                },
                400,
                origin
            );
        }

        const teacherName = full_name.trim();
        const teacherEmail = email.trim();

        // GENERATE TEMPORARY PASSWORD

        const temporaryPassword = generatePassword();

        // CREATE AUTH USER
        // Security-sensitive fields go into app_metadata.
        // full_name remains in user_metadata for display.

        const {
            data: authData,
            error: authError
        } = await supabaseAdmin.auth.admin.createUser({
            email: teacherEmail,
            password: temporaryPassword,
            email_confirm: true,

            app_metadata: {
                role: "teacher",
                school_id: schoolId
            },

            user_metadata: {
                full_name: teacherName
            }
        });

        if (authError || !authData?.user) {
            return respond(
                {
                    success: false,
                    error:
                        authError?.message ||
                        "Teacher account could not be created."
                },
                400,
                origin
            );
        }

        teacherId = authData.user.id;

        // CREATE / CONFIRM PROFILE

        const {
            error: profileError
        } = await supabaseAdmin
            .from("profiles")
            .upsert(
                {
                    id: teacherId,
                    full_name: teacherName,
                    email: teacherEmail,
                    role: "teacher",
                    school_id: schoolId
                },
                {
                    onConflict: "id"
                }
            );

        if (profileError) {
            throw new Error(
                "Profile creation failed: " +
                profileError.message
            );
        }

        // CREATE TEACHER RECORD

        const {
            error: teacherError
        } = await supabaseAdmin
            .from("teachers")
            .insert({
                id: teacherId,
                full_name: teacherName,
                email: teacherEmail,
                phone: phone || null,
                gender: gender || null,
                date_of_birth: date_of_birth || null,
                address: address || null,
                school_id: schoolId
            });

        if (teacherError) {
            throw new Error(
                "Teacher record creation failed: " +
                teacherError.message
            );
        }

        // ENCRYPT TEMPORARY PASSWORD

        const encrypted = await encryptPassword(
            temporaryPassword,
            teacherId
        );

        const createdAt = new Date().toISOString();

        // SAVE PASSWORD VAULT

        const {
            error: vaultError
        } = await supabaseAdmin
            .from("admin_password_vault")
            .upsert(
                {
                    account_id: teacherId,
                    account_type: "teacher",
                    school_id: schoolId,
                    encrypted_password:
                        encrypted.encrypted_password,
                    encryption_iv: encrypted.encryption_iv,
                    key_version: 1,
                    updated_at: createdAt
                },
                {
                    onConflict: "account_id,account_type"
                }
            );

        if (vaultError) {
            throw new Error(
                "Password vault creation failed: " +
                vaultError.message
            );
        }

        // SAVE SECURITY METADATA

        const {
            error: metadataError
        } = await supabaseAdmin
            .from("admin_account_security")
            .upsert(
                {
                    account_id: teacherId,
                    account_type: "teacher",
                    school_id: schoolId,
                    last_password_reset_at: createdAt,
                    updated_at: createdAt
                },
                {
                    onConflict: "account_id,account_type"
                }
            );

        if (metadataError) {
            throw new Error(
                "Security metadata creation failed: " +
                metadataError.message
            );
        }

        // SUCCESS

        return respond(
            {
                success: true,
                message: "Teacher account created successfully.",
                teacherId,
                temporaryPassword
            },
            200,
            origin
        );

    } catch (error) {
        console.error("CREATE TEACHER ERROR:", error);

        // ROLLBACK

        if (teacherId) {
            const cleanupTasks = [
                supabaseAdmin
                    .from("admin_account_security")
                    .delete()
                    .eq("account_id", teacherId)
                    .eq("account_type", "teacher"),

                supabaseAdmin
                    .from("admin_password_vault")
                    .delete()
                    .eq("account_id", teacherId)
                    .eq("account_type", "teacher"),

                supabaseAdmin
                    .from("teachers")
                    .delete()
                    .eq("id", teacherId),

                supabaseAdmin
                    .from("profiles")
                    .delete()
                    .eq("id", teacherId)
            ];

            const cleanupResults = await Promise.all(
                cleanupTasks
            );

            cleanupResults.forEach((result, index) => {
                if (result.error) {
                    console.error(
                        `ROLLBACK DATABASE ERROR ${index + 1}:`,
                        result.error
                    );
                }
            });

            const { error: authDeleteError } =
                await supabaseAdmin.auth.admin.deleteUser(
                    teacherId
                );

            if (authDeleteError) {
                console.error(
                    "AUTH ROLLBACK ERROR:",
                    authDeleteError
                );
            }
        }

        return respond(
            {
                success: false,
                error:
                    "Teacher account creation failed. " +
                    "Rollback was attempted. Check function logs if records remain."
            },
            500,
            origin
        );
    }
});
