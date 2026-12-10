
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

function respond(
    data: unknown,
    status = 200,
    origin = "https://sharkyy-y.github.io"
) {
    return Response.json(data, {
        status,
        headers: {
            ...corsHeaders(origin),
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache"
        }
    });
}

function base64ToBytes(value: string) {
    return Uint8Array.from(
        atob(value),
        character => character.charCodeAt(0)
    );
}

function toCryptoBuffer(bytes: Uint8Array): ArrayBuffer {
    // Copy bytes into an ArrayBuffer-backed view for strict Web Crypto typings.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
}

async function decryptPassword(
    encryptedPassword: string,
    encryptionIV: string,
    secret: string,
    accountId: string,
    accountType: string
) {
    const keyBytes = base64ToBytes(secret);

    if (keyBytes.length !== 32) {
        throw new Error("Invalid encryption key.");
    }

    const key = await crypto.subtle.importKey(
        "raw",
        toCryptoBuffer(keyBytes),
        { name: "AES-GCM" },
        false,
        ["decrypt"]
    );

    const iv = base64ToBytes(encryptionIV);
    const encryptedBytes = base64ToBytes(encryptedPassword);

    const additionalData = new TextEncoder().encode(
        `${accountType}:${accountId}`
    );

    const decrypted = await crypto.subtle.decrypt(
        {
            name: "AES-GCM",
            iv: toCryptoBuffer(iv),
            additionalData: toCryptoBuffer(additionalData)
        },
        key,
        toCryptoBuffer(encryptedBytes)
    );

    return new TextDecoder().decode(decrypted);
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
            {
                success: false,
                error: "Method not allowed."
            },
            405,
            origin
        );
    }

    try {

        // 1. Server configuration
        const supabaseUrl =
            Deno.env.get("SUPABASE_URL");

        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        const encryptionSecret =
            Deno.env.get("PASSWORD_VAULT_KEY");

        if (
            !supabaseUrl ||
            !serviceRoleKey ||
            !encryptionSecret
        ) {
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
        const authHeader =
            req.headers.get("Authorization");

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

        const token = authHeader.substring(7);

        const supabase = createClient(
            supabaseUrl,
            serviceRoleKey
        );

        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser(token);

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

        // 3. Verify administrator and retrieve school
        const {
            data: profile,
            error: profileError
        } = await supabase
            .from("profiles")
            .select("role, school_id, is_active")
            .eq("id", user.id)
            .single();

        if (
            profileError ||
            profile?.role !== "admin" ||
            profile?.is_active !== true ||
            !profile.school_id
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

        const schoolId = profile.school_id;

        // 4. Retrieve credentials belonging ONLY to this school
        const {
            data: vaultRows,
            error: vaultError
        } = await supabase
            .from("admin_password_vault")
            .select(`
                account_id,
                account_type,
                encrypted_password,
                encryption_iv,
                updated_at,
                school_id
            `)
            .eq("school_id", schoolId)
            .in("account_type", ["student", "teacher"])
            .order("updated_at", {
                ascending: false
            });

        if (vaultError) {
            console.error(
                "VAULT READ ERROR:",
                vaultError
            );

            return respond(
                {
                    success: false,
                    error: "Could not retrieve credentials."
                },
                500,
                origin
            );
        }

        const rows = vaultRows || [];

        // 5. Separate account IDs
        const studentIds = rows
            .filter(row => row.account_type === "student")
            .map(row => row.account_id);

        const teacherIds = rows
            .filter(row => row.account_type === "teacher")
            .map(row => row.account_id);

        // 6. Retrieve students from this school only
        let students: any[] = [];

        if (studentIds.length > 0) {

            const {
                data,
                error
            } = await supabase
                .from("students")
                .select(
                    "id, full_name, email, admission_number"
                )
                .eq("school_id", schoolId)
                .in("id", studentIds);

            if (error) throw error;

            students = data || [];
        }

        // 7. Retrieve teachers from this school only
        let teachers: any[] = [];

        if (teacherIds.length > 0) {

            const {
                data,
                error
            } = await supabase
                .from("teachers")
                .select(
                    "id, full_name, email"
                )
                .eq("school_id", schoolId)
                .in("id", teacherIds);

            if (error) throw error;

            teachers = data || [];
        }

        // 8. Create lookup maps
        const studentMap = new Map(
            students.map(student => [
                student.id,
                student
            ])
        );

        const teacherMap = new Map(
            teachers.map(teacher => [
                teacher.id,
                teacher
            ])
        );

        // 9. Decrypt credentials
        const credentials = await Promise.all(
            rows.map(async (row) => {

                const password = await decryptPassword(
                    row.encrypted_password,
                    row.encryption_iv,
                    encryptionSecret,
                    row.account_id,
                    row.account_type
                );

                if (row.account_type === "student") {

                    const student = studentMap.get(
                        row.account_id
                    );

                    if (!student) return null;

                    return {
                        id: student.id,
                        name: student.full_name,
                        email: student.email,
                        admission_number:
                            student.admission_number,
                        type: "student",
                        password,
                        updated_at: row.updated_at
                    };
                }

                if (row.account_type === "teacher") {

                    const teacher = teacherMap.get(
                        row.account_id
                    );

                    if (!teacher) return null;

                    return {
                        id: teacher.id,
                        name: teacher.full_name,
                        email: teacher.email,
                        type: "teacher",
                        password,
                        updated_at: row.updated_at
                    };
                }

                return null;
            })
        );

        // 10. Return this school's credentials only
        return respond(
            {
                success: true,
                credentials: credentials.filter(Boolean)
            },
            200,
            origin
        );

    } catch (error) {

        console.error(
            "GET ADMIN CREDENTIALS ERROR:",
            error
        );

        return respond(
            {
                success: false,
                error: "Could not load credentials."
            },
            500,
            origin
        );
    }
});
