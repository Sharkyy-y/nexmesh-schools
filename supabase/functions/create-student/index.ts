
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

function toCryptoBuffer(bytes: Uint8Array): ArrayBuffer {
    // Copy bytes into an ArrayBuffer-backed view for strict Web Crypto typings.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
}

async function encryptPassword(
    password: string,
    studentId: string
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
        `student:${studentId}`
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

    let studentUserId: string | null = null;
    let studentRecordId: string | null = null;

    try {
        // ==========================================
        // VERIFY AUTHENTICATED USER
        // ==========================================

        const token = authHeader.substring(7);

        const {
            data: { user },
            error: userError
        } = await supabaseAdmin.auth.getUser(token);

        if (userError || !user) {
            return respond(
                {
                    success: false,
                    error: "Unauthorized."
                },
                401,
                origin
            );
        }

        // ==========================================
        // VERIFY ADMIN ROLE AND SCHOOL
        // ==========================================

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
                    error:
                        "Administrator is not assigned to a school."
                },
                403,
                origin
            );
        }

        const schoolId = adminProfile.school_id;

        // ==========================================
        // READ AND VALIDATE STUDENT DETAILS
        // ==========================================

        const body = await req.json();

        const {
            studentId,
            full_name,
            admission_number,
            class_name,
            email,
            phone,
            gender,
            date_of_birth,
            guardian_name,
            guardian_phone,
            address
        } = body;

        if (
            typeof studentId !== "string" ||
            !studentId.trim() ||
            typeof full_name !== "string" ||
            !full_name.trim() ||
            typeof email !== "string" ||
            !email.trim()
        ) {
            return respond(
                {
                    success: false,
                    error:
                        "Student ID, full name and email are required."
                },
                400,
                origin
            );
        }

        studentRecordId = studentId.trim();

        // ==========================================
        // VERIFY STUDENT RECORD BELONGS TO SCHOOL
        // ==========================================

        const {
            data: studentRecord,
            error: studentLookupError
        } = await supabaseAdmin
            .from("students")
            .select("id, user_id, school_id")
            .eq("id", studentRecordId)
            .eq("school_id", schoolId)
            .maybeSingle();

        if (studentLookupError || !studentRecord) {
            return respond(
                {
                    success: false,
                    error:
                        "Student record not found in your school."
                },
                404,
                origin
            );
        }

        if (studentRecord.user_id) {
            return respond(
                {
                    success: false,
                    error:
                        "This student already has a linked account."
                },
                409,
                origin
            );
        }

        // ==========================================
        // GENERATE TEMPORARY PASSWORD
        // ==========================================

        const temporaryPassword = generatePassword();

        // ==========================================
        // CREATE AUTH USER
        // ==========================================

        const {
            data: authData,
            error: authError
        } = await supabaseAdmin.auth.admin.createUser({
            email: email.trim(),
            password: temporaryPassword,
            email_confirm: true,

            // Trusted server-controlled metadata.
            app_metadata: {
                role: "student",
                school_id: schoolId
            },

            // Display information only.
            user_metadata: {
                full_name: full_name.trim()
            }
        });

        if (authError || !authData?.user) {
            return respond(
                {
                    success: false,
                    error:
                        authError?.message ||
                        "Student account could not be created."
                },
                400,
                origin
            );
        }

        studentUserId = authData.user.id;

        // ==========================================
        // CONFIRM PROFILE
        // ==========================================

        const {
            error: profileError
        } = await supabaseAdmin
            .from("profiles")
            .upsert(
                {
                    id: studentUserId,
                    full_name: full_name.trim(),
                    email: email.trim(),
                    role: "student",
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

        // ==========================================
        // LINK AUTH USER TO EXISTING STUDENT RECORD
        // ==========================================

        const {
            data: linkedStudent,
            error: linkError
        } = await supabaseAdmin
            .from("students")
            .update({
                user_id: studentUserId,
                full_name: full_name.trim(),
                admission_number: admission_number || null,
                class_name: class_name || null,
                email: email.trim(),
                phone: phone || null,
                gender: gender || null,
                date_of_birth: date_of_birth || null,
                guardian_name: guardian_name || null,
                guardian_phone: guardian_phone || null,
                address: address || null,
                school_id: schoolId
            })
            .eq("id", studentRecordId)
            .eq("school_id", schoolId)
            .is("user_id", null)
            .select("id")
            .maybeSingle();

        if (linkError || !linkedStudent) {
            throw new Error(
                "Student record linking failed: " +
                (linkError?.message || "Record may already be linked.")
            );
        }

        // ==========================================
        // ENCRYPT TEMPORARY PASSWORD
        // ==========================================

        const encrypted = await encryptPassword(
            temporaryPassword,
            studentRecordId
        );

        const createdAt = new Date().toISOString();

        // ==========================================
        // SAVE PASSWORD VAULT
        // ==========================================

        const {
            error: vaultError
        } = await supabaseAdmin
            .from("admin_password_vault")
            .upsert(
                {
                    account_id: studentRecordId,
                    account_type: "student",
                    school_id: schoolId,
                    encrypted_password:
                        encrypted.encrypted_password,
                    encryption_iv:
                        encrypted.encryption_iv,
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

        // ==========================================
        // SAVE SECURITY METADATA
        // ==========================================

        const {
            error: metadataError
        } = await supabaseAdmin
            .from("admin_account_security")
            .upsert(
                {
                    account_id: studentRecordId,
                    account_type: "student",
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

        // ==========================================
        // SUCCESS
        // ==========================================

        return respond(
            {
                success: true,
                message:
                    "Student account created successfully.",
                studentId: studentRecordId,
                userId: studentUserId,
                temporaryPassword
            },
            200,
            origin
        );

    } catch (error) {
        console.error("CREATE STUDENT ERROR:", error);

        // ==========================================
        // ROLLBACK
        // ==========================================

        if (studentUserId) {
            const cleanupTasks = [
                supabaseAdmin
                    .from("admin_account_security")
                    .delete()
                    .eq("account_id", studentRecordId)
                    .eq("account_type", "student"),

                supabaseAdmin
                    .from("admin_password_vault")
                    .delete()
                    .eq("account_id", studentRecordId)
                    .eq("account_type", "student"),

                supabaseAdmin
                    .from("students")
                    .update({ user_id: null })
                    .eq("id", studentRecordId)
                    .eq("user_id", studentUserId),

                supabaseAdmin
                    .from("profiles")
                    .delete()
                    .eq("id", studentUserId)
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
                    studentUserId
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
                    "Student account creation failed. " +
                    "Rollback was attempted. Check Edge Function logs if records remain."
            },
            500,
            origin
        );
    }
});
