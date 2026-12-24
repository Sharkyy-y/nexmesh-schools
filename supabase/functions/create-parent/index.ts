
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = [
    "https://sharkyy-y.github.io",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
];

function cors(origin: string | null) {
    return {
        "Access-Control-Allow-Origin":
            origin && allowedOrigins.includes(origin)
                ? origin
                : allowedOrigins[0],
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

    const passwordCharacters = [
        randomCharacter(uppercase),
        randomCharacter(lowercase),
        randomCharacter(digits),
        randomCharacter(symbols)
    ];
    for (let i = 0; i < 16; i++) {
        passwordCharacters.push(randomCharacter(allCharacters));
    }
    for (let i = passwordCharacters.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [passwordCharacters[i], passwordCharacters[j]] =
            [passwordCharacters[j], passwordCharacters[i]];
    }
    return passwordCharacters.join("");
}

Deno.serve(async request => {
    const origin = request.headers.get("origin");
    const headers = cors(origin);

    if (origin && !allowedOrigins.includes(origin)) {
        return jsonResponse(
            { error: "Origin not allowed." },
            403,
            headers
        );
    }

    if (request.method === "OPTIONS") {
        return new Response("ok", { headers });
    }

    if (request.method !== "POST") {
        return jsonResponse(
            { error: "Method not allowed." },
            405,
            headers
        );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey =
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
        return jsonResponse(
            { error: "Server configuration is incomplete." },
            500,
            headers
        );
    }

    const supabase = createClient(
        supabaseUrl,
        serviceRoleKey,
        {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            }
        }
    );

    let parentId: string | null = null;

    try {
        const authorization =
            request.headers.get("Authorization");

        if (!authorization?.startsWith("Bearer ")) {
            return jsonResponse(
                { error: "Authentication required." },
                401,
                headers
            );
        }

        const token = authorization.substring(7);

        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser(token);

        if (authError || !user) {
            return jsonResponse(
                { error: "Invalid session." },
                401,
                headers
            );
        }

                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(token);
        const claims = claimsData?.claims;

        if (claimsError || !claims || claims.sub !== user.id) {
            return jsonResponse({ error: "Invalid session." }, 401, headers);
        }

        if (claims.aal !== "aal2") {
            return jsonResponse({ error: "Administrator MFA verification is required." }, 403, headers);
        }

        // Privileged admin actions require a verified second factor.
const { data: admin, error: adminError } =
            await supabase
                .from("profiles")
                .select("id, role, school_id, is_active")
                .eq("id", user.id)
                .single();

        if (
            adminError ||
            !admin ||
            admin.role !== "admin" ||
            admin.is_active !== true ||
            !admin.school_id
        ) {
            return jsonResponse(
                { error: "Administrator access required." },
                403,
                headers
            );
        }

        const body = await request.json();

        const fullName =
            String(body.full_name || "").trim();

        const username =
            String(body.username || "")
                .trim()
                .toLowerCase();

        const recoveryEmail = body.email
            ? String(body.email).trim().toLowerCase()
            : null;

        const phone = body.phone
            ? String(body.phone).trim()
            : null;

        const relationship = body.relationship
            ? String(body.relationship).trim()
            : null;

        const childIds = Array.isArray(body.childIds)
            ? [...new Set(body.childIds)]
            : [];

        if (fullName.length < 2) {
            return jsonResponse(
                { error: "Enter the parent's full name." },
                400,
                headers
            );
        }

        if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
            return jsonResponse(
                {
                    error:
                        "Username must be 3–30 characters and contain only letters, numbers, dots, underscores or hyphens."
                },
                400,
                headers
            );
        }

        if (!recoveryEmail && !phone) {
            return jsonResponse(
                {
                    error:
                        "Provide at least one recovery contact: email or phone."
                },
                400,
                headers
            );
        }

        if (
            recoveryEmail &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)
        ) {
            return jsonResponse(
                { error: "Enter a valid email address." },
                400,
                headers
            );
        }

        if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
            return jsonResponse(
                {
                    error:
                        "Enter the phone number in international format, for example +2547XXXXXXXX."
                },
                400,
                headers
            );
        }

        if (childIds.length === 0) {
            return jsonResponse(
                { error: "Select at least one child." },
                400,
                headers
            );
        }

        if (
            childIds.some(
                id =>
                    typeof id !== "string" ||
                    !/^[0-9a-f-]{36}$/i.test(id)
            )
        ) {
            return jsonResponse(
                { error: "One or more child IDs are invalid." },
                400,
                headers
            );
        }

        // Check username uniqueness within this school.
        const { data: existingUsername, error: usernameError } =
            await supabase
                .from("profiles")
                .select("id")
                .eq("school_id", admin.school_id)
                .ilike("username", username)
                .limit(1);

        if (usernameError) throw usernameError;

        if (existingUsername?.length) {
            return jsonResponse(
                { error: "That username is already in use." },
                409,
                headers
            );
        }

        // Check phone uniqueness within this school.
        if (phone) {
            const { data: existingPhone, error: phoneError } =
                await supabase
                    .from("profiles")
                    .select("id")
                    .eq("school_id", admin.school_id)
                    .eq("phone", phone)
                    .limit(1);

            if (phoneError) throw phoneError;

            if (existingPhone?.length) {
                return jsonResponse(
                    {
                        error:
                            "That phone number is already registered."
                    },
                    409,
                    headers
                );
            }
        }

        // Confirm every selected child belongs to this school.
        const { data: children, error: childrenError } =
            await supabase
                .from("students")
                .select("id")
                .eq("school_id", admin.school_id)
                .in("id", childIds);

        if (
            childrenError ||
            !children ||
            children.length !== childIds.length
        ) {
            return jsonResponse(
                {
                    error:
                        "One or more selected students do not belong to your school."
                },
                400,
                headers
            );
        }

        const temporaryPassword = generatePassword();

        const authEmail = recoveryEmail ||
            `parent.${crypto.randomUUID()}@accounts.threerivers.invalid`;

        // STEP 1: Create the Auth user.
        // Supabase generates the user ID.
        // The INSERT trigger safely waits for trusted metadata.
        const {
            data: createdUser,
            error: createError
        } = await supabase.auth.admin.createUser({
            email: authEmail,
            password: temporaryPassword,
            email_confirm: true,
            user_metadata: {
                full_name: fullName
            }
        });

        if (createError || !createdUser.user) {
            throw new Error(
                createError?.message ||
                "Could not create parent authentication account."
            );
        }

        parentId = createdUser.user.id;

        // STEP 2: Assign trusted metadata explicitly.
        // This UPDATE activates the metadata-update trigger.
        const {
            data: updatedUser,
            error: metadataError
        } = await supabase.auth.admin.updateUserById(
            parentId,
            {
                app_metadata: {
                    role: "parent",
                    school_id: admin.school_id
                }
            }
        );

        if (metadataError || !updatedUser.user) {
            throw new Error(
                metadataError?.message ||
                "Could not assign trusted parent account metadata."
            );
        }

        // STEP 3: Confirm the database trigger created the profile.
        const { data: triggeredProfile, error: triggeredProfileError } =
            await supabase
                .from("profiles")
                .select("id, role, school_id")
                .eq("id", parentId)
                .maybeSingle();

        if (
            triggeredProfileError ||
            !triggeredProfile ||
            triggeredProfile.role !== "parent" ||
            triggeredProfile.school_id !== admin.school_id
        ) {
            throw new Error(
                "The parent profile was not created correctly by the database trigger."
            );
        }

        // STEP 4: Save the additional parent profile details.
        const { error: profileError } = await supabase
            .from("profiles")
            .upsert(
                {
                    id: parentId,
                    full_name: fullName,
                    email: recoveryEmail,
                    username,
                    phone,
                    role: "parent",
                    school_id: admin.school_id
                },
                { onConflict: "id" }
            );

        if (profileError) {
            throw new Error(
                `Parent profile update failed: ${profileError.message}`
            );
        }

        // STEP 5: Link the selected children.
        const parentLinks = childIds.map(studentId => ({
            parent_id: parentId,
            student_id: studentId,
            relationship,
            school_id: admin.school_id
        }));

        const { error: linkError } = await supabase
            .from("parent_students")
            .insert(parentLinks);

        if (linkError) {
            throw new Error(
                `Child linking failed: ${linkError.message}`
            );
        }

        // STEP 6: Save account security metadata.
        const now = new Date().toISOString();

        const { error: securityError } = await supabase
            .from("admin_account_security")
            .upsert(
                {
                    account_id: parentId,
                    account_type: "parent",
                    school_id: admin.school_id,
                    last_password_reset_at: now,
                    updated_at: now
                },
                {
                    onConflict: "account_id,account_type"
                }
            );

        if (securityError) {
            throw new Error(
                `Security metadata save failed: ${securityError.message}`
            );
        }

        return jsonResponse(
            {
                success: true,
                message: "Parent account created successfully.",
                parentId,
                full_name: fullName,
                username,
                phone,
                email: recoveryEmail,
                temporary_password: temporaryPassword
            },
            200,
            headers
        );

    } catch (error) {
        // Roll back resources created for this parent.
        if (parentId) {
            await supabase
                .from("parent_students")
                .delete()
                .eq("parent_id", parentId);

            await supabase
                .from("admin_account_security")
                .delete()
                .eq("account_id", parentId)
                .eq("account_type", "parent");

            await supabase
                .from("profiles")
                .delete()
                .eq("id", parentId);

            await supabase.auth.admin.deleteUser(parentId);
        }

        console.error("create-parent error:", error);

        return jsonResponse(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Parent account creation failed."
            },
            500,
            headers
        );
    }
});
