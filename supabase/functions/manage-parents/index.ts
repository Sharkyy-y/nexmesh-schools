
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
        return new Response("Origin not allowed", { status: 403 });
    }

    const corsHeaders = getCorsHeaders(origin);

    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
        return jsonResponse(
            { error: "Method not allowed." },
            405,
            corsHeaders
        );
    }

    try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL");
        const serviceRoleKey =
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (!supabaseUrl || !serviceRoleKey) {
            throw new Error("Server configuration is incomplete.");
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

        // AUTHENTICATION

        const authorization = req.headers.get("Authorization");

        if (!authorization?.startsWith("Bearer ")) {
            return jsonResponse(
                { error: "Authentication required." },
                401,
                corsHeaders
            );
        }

        const token = authorization.substring(7).trim();

        const {
            data: { user },
            error: authError
        } = await supabase.auth.getUser(token);

        if (authError || !user) {
            return jsonResponse(
                { error: "Your session is invalid or expired." },
                401,
                corsHeaders
            );
        }

        // VERIFY ACTIVE ADMINISTRATOR AND SCHOOL

                        const { data: claimsData, error: claimsError } =
            await supabase.auth.getClaims(token);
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
            error: profileError
        } = await supabase
            .from("profiles")
            .select("id, role, school_id, is_active")
            .eq("id", user.id)
            .maybeSingle();

        if (profileError) {
            console.error(profileError.message);

            return jsonResponse(
                { error: "Could not verify administrator account." },
                500,
                corsHeaders
            );
        }

        if (!adminProfile || adminProfile.role !== "admin") {
            return jsonResponse(
                { error: "Administrator access denied." },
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

        // REQUEST BODY

        let body: {
            action?: string;
            parent_id?: string;
            full_name?: string;
            username?: string;
            phone?: string | null;
            email?: string | null;
            links?: Array<{
                student_id?: string;
                relationship?: string;
            }>;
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

        // =========================================
        // ACTION: LIST ACTIVE PARENTS
        // =========================================

        if (body.action === "list") {
            const parents: Record<string, unknown>[] = [];
            const pageSize = 500;
            let parentOffset = 0;

            // Fetch parent accounts in deterministic pages.
            while (true) {
                const { data, error } = await supabase
                    .from("profiles")
                    .select(`
                        id,
                        full_name,
                        email,
                        username,
                        phone,
                        created_at
                    `)
                    .eq("role", "parent")
                    .eq("is_active", true)
                    .eq("school_id", schoolId)
                    .order("full_name", { ascending: true })
                    .order("id", { ascending: true })
                    .range(
                        parentOffset,
                        parentOffset + pageSize - 1
                    );

                if (error) {
                    console.error(error.message);

                    return jsonResponse(
                        { error: "Could not load parent accounts." },
                        500,
                        corsHeaders
                    );
                }

                parents.push(...(data || []));

                if (!data || data.length < pageSize) break;

                parentOffset += pageSize;
            }

            const parentIds = parents.map(
                parent => parent.id as string
            );

            const linksByParent = new Map<
                string,
                Record<string, unknown>[]
            >();

            // Keep each relationship request bounded and page in a
            // stable order so large schools do not exceed URL limits
            // or omit records between pages.
            const parentBatchSize = 200;

            for (
                let parentBatchOffset = 0;
                parentBatchOffset < parentIds.length;
                parentBatchOffset += parentBatchSize
            ) {
                const parentIdBatch = parentIds.slice(
                    parentBatchOffset,
                    parentBatchOffset + parentBatchSize
                );

                let linkOffset = 0;

                while (true) {
                    const { data, error } = await supabase
                        .from("parent_students")
                        .select(`
                            parent_id,
                            student_id,
                            relationship,
                            students (
                                id,
                                full_name,
                                admission_number,
                                class_name
                            )
                        `)
                        .eq("school_id", schoolId)
                        .in("parent_id", parentIdBatch)
                        .order("parent_id", { ascending: true })
                        .order("student_id", { ascending: true })
                        .range(
                            linkOffset,
                            linkOffset + pageSize - 1
                        );

                    if (error) {
                        console.error(error.message);

                        return jsonResponse(
                            {
                                error:
                                    "Could not load student relationships."
                            },
                            500,
                            corsHeaders
                        );
                    }

                    for (const link of data || []) {
                        const parentId = link.parent_id as string;
                        const parentLinks =
                            linksByParent.get(parentId) || [];

                        parentLinks.push(link);
                        linksByParent.set(parentId, parentLinks);
                    }

                    if (!data || data.length < pageSize) break;

                    linkOffset += pageSize;
                }
            }

            const parentsWithStudents = parents.map(parent => {
                const parentLinks =
                    linksByParent.get(parent.id as string) || [];

                return {
                    ...parent,
                    linked_students: parentLinks.map(link => {
                        const student = link.students as
                            | Record<string, unknown>
                            | null;

                        return {
                            id: link.student_id,
                            full_name:
                                student?.full_name || "Unknown student",
                            admission_number:
                                student?.admission_number || "",
                            class_name:
                                student?.class_name || "",
                            relationship:
                                link.relationship || ""
                        };
                    })
                };
            });

            const linkedParents = parentsWithStudents.filter(parent => {
                const linked = parent.linked_students as unknown[];
                return linked.length > 0;
            }).length;

            return jsonResponse(
                {
                    success: true,
                    parents: parentsWithStudents,
                    statistics: {
                        total_parents: parents.length,
                        parents_with_students: linkedParents,
                        parents_without_students:
                            parents.length - linkedParents
                    }
                },
                200,
                corsHeaders
            );
        }

        // =========================================
        // ACTION: UPDATE ACTIVE PARENT
        // =========================================

        if (body.action === "update") {
            const parentId = body.parent_id?.trim();

            if (
                !parentId ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentId)
            ) {
                return jsonResponse(
                    { error: "Invalid parent account ID." },
                    400,
                    corsHeaders
                );
            }

            const fullName = body.full_name?.trim();
            const username = body.username?.trim().toLowerCase();
            const phone = body.phone?.trim() || null;
            const email = body.email?.trim().toLowerCase() || null;

            if (!fullName || fullName.length > 120) {
                return jsonResponse(
                    { error: "Enter a valid parent name." },
                    400,
                    corsHeaders
                );
            }

            if (
                !username ||
                username.length < 3 ||
                username.length > 30 ||
                !/^[a-zA-Z0-9._-]+$/.test(username)
            ) {
                return jsonResponse(
                    {
                        error:
                            "Username must be 3–30 characters and use only letters, numbers, dots, underscores or hyphens."
                    },
                    400,
                    corsHeaders
                );
            }

            if (phone && phone.length > 30) {
                return jsonResponse(
                    { error: "Phone number is too long." },
                    400,
                    corsHeaders
                );
            }

            if (
                email &&
                (
                    email.length > 254 ||
                    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
                )
            ) {
                return jsonResponse(
                    { error: "Enter a valid recovery email address." },
                    400,
                    corsHeaders
                );
            }

            // CONFIRM ACTIVE PARENT IN THIS SCHOOL

            const {
                data: targetParent,
                error: targetError
            } = await supabase
                .from("profiles")
                .select("id, is_active")
                .eq("id", parentId)
                .eq("role", "parent")
                .eq("school_id", schoolId)
                .maybeSingle();

            if (targetError) {
                console.error(targetError.message);

                return jsonResponse(
                    { error: "Could not verify the parent account." },
                    500,
                    corsHeaders
                );
            }

            if (!targetParent) {
                return jsonResponse(
                    { error: "Parent account not found in your school." },
                    404,
                    corsHeaders
                );
            }

            if (targetParent.is_active !== true) {
                return jsonResponse(
                    { error: "This parent account is deactivated and cannot be edited." },
                    403,
                    corsHeaders
                );
            }

            // UPDATE ONLY PERMITTED PROFILE FIELDS.
            // Repeat the active and school checks in the update
            // to prevent editing an account deactivated in between.

            const {
                data: updatedParent,
                error: updateError
            } = await supabase
                .from("profiles")
                .update({
                    full_name: fullName,
                    username,
                    phone,
                    email
                })
                .eq("id", parentId)
                .eq("role", "parent")
                .eq("is_active", true)
                .eq("school_id", schoolId)
                .select(`
                    id,
                    full_name,
                    username,
                    phone,
                    email
                `)
                .maybeSingle();

            if (updateError) {
                console.error(
                    "Parent update failed:",
                    updateError.message
                );

                if (updateError.code === "23505") {
                    return jsonResponse(
                        {
                            error:
                                "That username or phone number is already in use in this school."
                        },
                        409,
                        corsHeaders
                    );
                }

                return jsonResponse(
                    { error: "Could not update the parent account." },
                    500,
                    corsHeaders
                );
            }

            if (!updatedParent) {
                return jsonResponse(
                    {
                        error:
                            "Parent account could not be updated. It may have been deactivated."
                    },
                    404,
                    corsHeaders
                );
            }

            return jsonResponse(
                {
                    success: true,
                    message: "Parent details updated successfully.",
                    parent: updatedParent
                },
                200,
                corsHeaders
            );
        }

        // =========================================
        // ACTION: SYNCHRONIZE A PARENT'S STUDENT LINKS
        // =========================================

        if (body.action === "sync_links") {
            const parentId = body.parent_id?.trim();

            if (
                !parentId ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentId)
            ) {
                return jsonResponse(
                    { error: "Invalid parent account ID." },
                    400,
                    corsHeaders
                );
            }

            if (
                !Array.isArray(body.links) ||
                body.links.length > 1000 ||
                body.links.some(link =>
                    !link ||
                    typeof link.student_id !== "string" ||
                    typeof link.relationship !== "string"
                )
            ) {
                return jsonResponse(
                    { error: "Student links contain invalid details." },
                    400,
                    corsHeaders
                );
            }

            const {
                data: linkResult,
                error: linkError
            } = await supabase.rpc(
                "admin_sync_parent_student_links",
                {
                    p_admin_id: user.id,
                    p_school_id: schoolId,
                    p_verified_aal: claims.aal,
                    p_parent_id: parentId,
                    p_links: body.links
                }
            );

            if (linkError) {
                console.error(
                    "Parent student-link synchronization failed:",
                    linkError.message
                );

                if (linkError.code === "42501") {
                    return jsonResponse(
                        { error: "Administrator access or MFA verification could not be confirmed." },
                        403,
                        corsHeaders
                    );
                }

                if (linkError.code === "P0002") {
                    return jsonResponse(
                        { error: "The active parent account was not found in this school." },
                        404,
                        corsHeaders
                    );
                }

                if (linkError.code === "22023") {
                    return jsonResponse(
                        { error: linkError.message },
                        400,
                        corsHeaders
                    );
                }

                return jsonResponse(
                    { error: "Student links could not be saved." },
                    500,
                    corsHeaders
                );
            }

            return jsonResponse(
                {
                    success: true,
                    linked_students: linkResult?.linked_students ?? body.links.length,
                    message: "Parent student links saved successfully."
                },
                200,
                corsHeaders
            );
        }

        return jsonResponse(
            { error: "Unsupported operation." },
            400,
            corsHeaders
        );

    } catch (error) {
        console.error(
            "Manage parents error:",
            error instanceof Error ? error.message : "Unknown error"
        );

        return jsonResponse(
            { error: "An unexpected server error occurred." },
            500,
            corsHeaders
        );
    }
});
