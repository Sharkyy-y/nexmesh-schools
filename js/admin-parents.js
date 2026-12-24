
// ==========================================
// THREE RIVERS ACADEMY
// ADMIN PARENT MANAGEMENT
// ==========================================

let adminParents = [];

let adminParentsStatistics = {
    total_parents: 0,
    parents_with_students: 0,
    parents_without_students: 0
};

// ==========================================
// HELPERS
// ==========================================

function parentElement(id) {
    return document.getElementById(id);
}

function escapeParentHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function setParentText(id, value) {
    const element = parentElement(id);

    if (element) {
        element.textContent = value;
    }
}

// ==========================================
// PAGE STYLES
// ==========================================

function addParentDirectoryStyles() {
    if (parentElement("adminParentDirectoryStyles")) return;

    const style = document.createElement("style");

    style.id = "adminParentDirectoryStyles";

    style.textContent = `
        .parent-record-card {
            display: grid;
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
            gap: 22px;
            padding: 22px;
            margin-bottom: 15px;
            border: 1px solid #e5e7eb;
            border-radius: 15px;
            background: #ffffff;
            transition: box-shadow .2s, transform .2s;
        }

        .parent-record-card:hover {
            box-shadow: 0 7px 22px rgba(0,0,0,.06);
            transform: translateY(-2px);
        }

        .parent-record-main {
            display: flex;
            gap: 15px;
            min-width: 0;
        }

        .parent-record-avatar {
            width: 48px;
            height: 48px;
            min-width: 48px;
            display: grid;
            place-items: center;
            border-radius: 14px;
            background: #dcfce7;
            color: #166534;
            font-size: 20px;
            font-weight: 800;
        }

        .parent-record-info {
            min-width: 0;
        }

        .parent-record-info h3 {
            margin: 2px 0 9px;
            color: #14532d;
            font-size: 17px;
            overflow-wrap: anywhere;
        }

        .parent-record-info p {
            margin: 5px 0;
            color: #64748b;
            font-size: 13px;
            overflow-wrap: anywhere;
        }

        .parent-record-students {
            padding: 15px;
            border-radius: 12px;
            background: #f8fafc;
        }

        .parent-record-students h4 {
            margin: 0 0 12px;
            color: #334155;
            font-size: 13px;
        }

        .parent-linked-student {
            padding: 10px 0;
            border-bottom: 1px solid #e2e8f0;
        }

        .parent-linked-student:last-child {
            border-bottom: 0;
        }

        .parent-linked-student strong {
            display: block;
            color: #1e293b;
            font-size: 13px;
        }

        .parent-linked-student span {
            display: block;
            margin-top: 4px;
            color: #64748b;
            font-size: 12px;
        }

        .parent-link-status {
            display: inline-block;
            margin-top: 9px;
            padding: 5px 9px;
            border-radius: 20px;
            background: #dcfce7;
            color: #166534;
            font-size: 11px;
            font-weight: 700;
        }

        .parent-link-status.unlinked {
            background: #fef3c7;
            color: #92400e;
        }

        .parent-card-actions {
            display: flex;
            gap: 9px;
            flex-wrap: wrap;
            margin-top: 16px;
        }

        .parent-action-button {
            padding: 9px 15px;
            border: 0;
            border-radius: 8px;
            background: #166534;
            color: white;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
        }

        .parent-action-button:hover {
            background: #14532d;
        }

        .parent-links-action {
            background: #0f766e;
        }

        .parent-links-action:hover {
            background: #115e59;
        }

        .parent-link-option {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(130px, 170px);
            align-items: center;
            gap: 14px;
            padding: 13px 14px;
            border: 1px solid #e5e7eb;
            border-radius: 11px;
            background: #fff;
        }

        .parent-link-main {
            display: flex;
            align-items: center;
            gap: 11px;
            min-width: 0;
            cursor: pointer;
        }

        .parent-link-main input {
            width: 18px;
            height: 18px;
            flex: 0 0 auto;
            accent-color: #15803d;
        }

        .parent-link-student-details {
            display: block;
            min-width: 0;
        }

        .parent-link-student-details strong {
            display: block;
            color: #1f2937;
            font-size: 13px;
            overflow-wrap: anywhere;
        }

        .parent-link-student-details small {
            display: block;
            margin-top: 4px;
            color: #64748b;
            font-size: 11px;
            line-height: 1.5;
        }

        .parent-link-relationship {
            width: 100%;
            min-width: 0;
            padding: 9px 10px;
            border: 1px solid #d1d5db;
            border-radius: 8px;
            background: #fff;
            font-size: 12px;
        }

        .parent-link-relationship:disabled {
            background: #f8fafc;
            color: #94a3b8;
        }

        @media (max-width: 520px) {
            .parent-link-option {
                grid-template-columns: minmax(0, 1fr);
            }
        }

        .parent-directory-empty {
            padding: 45px 20px;
            text-align: center;
            color: #64748b;
        }

        .parent-directory-empty h3 {
            color: #334155;
            margin-bottom: 8px;
        }

        @media (max-width: 700px) {
            .parent-record-card {
                grid-template-columns: 1fr;
            }
        }
    `;

    document.head.appendChild(style);
}

// ==========================================
// LOAD PARENT DIRECTORY
// ==========================================

async function loadAdminParents() {
    const accessPromise = window.nexmeshAdminAccessPromise;

    if (accessPromise && !(await accessPromise)) {
        return;
    }

    const container = parentElement("parentsContainer");
    const refreshButton = parentElement("refreshParentsButton");
    const message = parentElement("parentsDirectoryMessage");

    if (!container) return;

    container.innerHTML = `
        <div class="parents-loading">
            <div class="parents-spinner"></div>
            <span>Loading parent accounts...</span>
        </div>
    `;

    if (message) {
        message.textContent = "";
        message.style.color = "";
    }

    if (refreshButton) {
        refreshButton.disabled = true;
        refreshButton.textContent = "Loading...";
    }

    try {
        const {
            data: { user },
            error: userError
        } = await supabaseClient.auth.getUser();

        if (userError || !user) {
            window.location.href = "login.html";
            return;
        }

        const { data, error } =
            await supabaseClient.functions.invoke(
                "manage-parents",
                {
                    body: {
                        action: "list"
                    }
                }
            );

        if (error) {
            console.error("PARENT DIRECTORY ERROR:", error);

            throw new Error(
                data?.error ||
                error.message ||
                "Unable to contact the parent management service."
            );
        }

        if (!data || !data.success) {
            throw new Error(
                data?.error || "Unable to load parent accounts."
            );
        }

        adminParents = Array.isArray(data.parents)
            ? data.parents
            : [];

        adminParentsStatistics = data.statistics || {
            total_parents: adminParents.length,
            parents_with_students: 0,
            parents_without_students: 0
        };

        updateParentStatistics();
        renderAdminParents();

    } catch (error) {
        console.error("ADMIN PARENT DIRECTORY ERROR:", error);

        container.innerHTML = `
            <div class="parent-directory-empty">
                <h3>Unable to load parent accounts</h3>
                <p>${escapeParentHTML(error.message)}</p>
            </div>
        `;

        setParentText("parentsVisibleCount", "Unavailable");

        if (message) {
            message.textContent = error.message;
            message.style.color = "#dc2626";
        }

    } finally {
        if (refreshButton) {
            refreshButton.disabled = false;
            refreshButton.textContent = "↻ Refresh";
        }
    }
}

// ==========================================
// UPDATE STATISTICS
// ==========================================

function updateParentStatistics() {
    setParentText(
        "parentsCount",
        adminParentsStatistics.total_parents ?? adminParents.length
    );

    setParentText(
        "parentLinkedCount",
        adminParentsStatistics.parents_with_students ?? 0
    );

    setParentText(
        "parentUnlinkedCount",
        adminParentsStatistics.parents_without_students ?? 0
    );
}

// ==========================================
// RENDER PARENT DIRECTORY
// ==========================================

function renderAdminParents() {
    const container = parentElement("parentsContainer");

    if (!container) return;

    const searchInput = parentElement("parentSearch");
    const filterInput = parentElement("parentFilter");

    const search = searchInput
        ? searchInput.value.trim().toLowerCase()
        : "";

    const filter = filterInput
        ? filterInput.value
        : "all";

    const visibleParents = adminParents.filter(parent => {
        const students = Array.isArray(parent.linked_students)
            ? parent.linked_students
            : [];

        const hasStudents = students.length > 0;

        const matchesFilter =
            filter === "all" ||
            (filter === "linked" && hasStudents) ||
            (filter === "unlinked" && !hasStudents);

        const searchableText = [
            parent.full_name,
            parent.username,
            parent.phone,
            parent.email,
            ...students.map(student => student.full_name),
            ...students.map(student => student.admission_number)
        ].join(" ").toLowerCase();

        return matchesFilter && searchableText.includes(search);
    });

    const titles = {
        all: "All Parents",
        linked: "Parents With Linked Students",
        unlinked: "Parents Without Linked Students"
    };

    setParentText(
        "parentsListTitle",
        titles[filter] || "All Parents"
    );

    setParentText(
        "parentsVisibleCount",
        visibleParents.length
    );

    if (visibleParents.length === 0) {
        container.innerHTML = `
            <div class="parent-directory-empty">
                <h3>No parents found</h3>
                <p>
                    ${
                        adminParents.length === 0
                            ? "No parent accounts have been registered yet."
                            : "Try changing your search or filter."
                    }
                </p>
            </div>
        `;

        return;
    }

    container.innerHTML = visibleParents.map(parent => {
        const students = Array.isArray(parent.linked_students)
            ? parent.linked_students
            : [];

        const initial = String(
            parent.full_name || "P"
        ).charAt(0).toUpperCase();

        const studentHTML = students.length > 0
            ? students.map(student => `
                <div class="parent-linked-student">
                    <strong>
                        ${escapeParentHTML(student.full_name || "Unnamed student")}
                    </strong>

                    <span>
                        Admission:
                        ${escapeParentHTML(student.admission_number || "—")}
                    </span>

                    <span>
                        Class:
                        ${escapeParentHTML(student.class_name || "Not assigned")}
                    </span>

                    <span>
                        Relationship:
                        ${escapeParentHTML(student.relationship || "Not specified")}
                    </span>
                </div>
            `).join("")
            : `
                <div class="parent-linked-student">
                    <strong>No linked students</strong>
                    <span>This parent account has no student connections.</span>
                </div>
            `;

        return `
            <article class="parent-record-card">

                <div class="parent-record-main">

                    <div class="parent-record-avatar">
                        ${escapeParentHTML(initial)}
                    </div>

                    <div class="parent-record-info">

                        <h3>
                            ${escapeParentHTML(parent.full_name || "Unnamed Parent")}
                        </h3>

                        <p>
                            <strong>Username:</strong>
                            ${escapeParentHTML(parent.username || "Not set")}
                        </p>

                        <p>
                            <strong>Email:</strong>
                            ${escapeParentHTML(parent.email || "Not provided")}
                        </p>

                        <p>
                            <strong>Phone:</strong>
                            ${escapeParentHTML(parent.phone || "Not provided")}
                        </p>

                        <span class="parent-link-status ${students.length === 0 ? "unlinked" : ""}">
                            ${
                                students.length > 0
                                    ? `${students.length} linked student${students.length === 1 ? "" : "s"}`
                                    : "No linked students"
                            }
                        </span>

                        <div class="parent-card-actions">
                            <button
                                type="button"
                                class="parent-action-button"
                                data-parent-action="edit"
                                data-parent-id="${escapeParentHTML(parent.id)}"
                            >
                                ✏️ Edit Parent
                            </button>

                            <button
                                type="button"
                                class="parent-action-button parent-links-action"
                                data-parent-action="links"
                                data-parent-id="${escapeParentHTML(parent.id)}"
                            >
                                🔗 Manage Students
                            </button>
                        </div>

                    </div>

                </div>

                <div class="parent-record-students">
                    <h4>Linked Students</h4>
                    ${studentHTML}
                </div>

            </article>
        `;
    }).join("");
}

// ==========================================
// OPEN EDIT PARENT MODAL
// ==========================================

function openEditParentModal(parentId) {
    const parent = adminParents.find(
        item => String(item.id) === String(parentId)
    );

    if (!parent) {
        alert("Parent account could not be found.");
        return;
    }

    parentElement("editParentId").value = parent.id;
    parentElement("editParentName").value = parent.full_name || "";
    parentElement("editParentUsername").value = parent.username || "";
    parentElement("editParentPhone").value = parent.phone || "";
    parentElement("editParentEmail").value = parent.email || "";

    const message = parentElement("editParentMessage");

    if (message) {
        message.textContent = "";
        message.style.color = "";
    }

    parentElement("editParentModal").style.display = "block";
}

function closeEditParentModal() {
    const modal = parentElement("editParentModal");

    if (modal) {
        modal.style.display = "none";
    }
}

// ==========================================
// SAVE EDITED PARENT
// ==========================================

async function saveEditedParent(event) {
    event.preventDefault();

    const form = parentElement("editParentForm");
    const saveButton = form.querySelector(
        'button[type="submit"]'
    );

    const message = parentElement("editParentMessage");

    const parentId = parentElement("editParentId").value;

    const updatedParent = {
        parent_id: parentId,
        full_name: parentElement("editParentName").value.trim(),
        username: parentElement("editParentUsername").value.trim(),
        phone: parentElement("editParentPhone").value.trim(),
        email: parentElement("editParentEmail").value.trim()
    };

    if (!updatedParent.full_name || !updatedParent.username) {
        message.textContent = "Full name and username are required.";
        message.style.color = "#dc2626";
        return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";

    message.textContent = "Updating parent information...";
    message.style.color = "#64748b";

    try {
        const { data, error } =
            await supabaseClient.functions.invoke(
                "manage-parents",
                {
                    body: {
                        action: "update",
                        ...updatedParent
                    }
                }
            );

        if (error) {
            throw new Error(
                data?.error ||
                error.message ||
                "Unable to update parent information."
            );
        }

        if (!data || !data.success) {
            throw new Error(
                data?.error || "Parent information could not be updated."
            );
        }

        const index = adminParents.findIndex(
            parent => String(parent.id) === String(parentId)
        );

        if (index !== -1) {
            adminParents[index] = {
                ...adminParents[index],
                full_name: updatedParent.full_name,
                username: updatedParent.username,
                phone: updatedParent.phone,
                email: updatedParent.email
            };
        }

        renderAdminParents();

        message.textContent = "Parent information updated successfully.";
        message.style.color = "#15803d";

        setTimeout(() => {
            closeEditParentModal();
        }, 900);

    } catch (error) {
        console.error("UPDATE PARENT ERROR:", error);

        message.textContent = error.message;
        message.style.color = "#dc2626";

    } finally {
        saveButton.disabled = false;
        saveButton.textContent = "Save Changes";
    }
}

// ==========================================
// MANAGE A PARENT'S LINKED STUDENTS
// ==========================================

let adminParentLinkRequestToken = 0;

let adminParentLinkState = {
    parentId: "",
    schoolId: "",
    currentLinkCount: 0,
    previousFocus: null,
    previousBodyOverflow: "",
    loaded: false,
    isSaving: false
};

const parentRelationshipOptions = [
    "Parent",
    "Mother",
    "Father",
    "Guardian",
    "Grandparent",
    "Other"
];

function normalizeParentRelationship(value) {
    const normalized = String(value || "Parent").trim().toLowerCase();

    return parentRelationshipOptions.find(
        option => option.toLowerCase() === normalized
    ) || "Other";
}

async function getAdminParentLinkSchoolId() {
    const {
        data: { user },
        error: userError
    } = await supabaseClient.auth.getUser();

    if (userError || !user) {
        throw new Error("Your session has expired. Please sign in again.");
    }

    const {
        data: profile,
        error: profileError
    } = await supabaseClient
        .from("profiles")
        .select("role, school_id, is_active")
        .eq("id", user.id)
        .maybeSingle();

    if (
        profileError ||
        !profile ||
        profile.role !== "admin" ||
        profile.is_active !== true ||
        !profile.school_id
    ) {
        throw new Error("Active administrator access could not be verified.");
    }

    const {
        data: assurance,
        error: assuranceError
    } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();

    if (assuranceError || assurance?.currentLevel !== "aal2") {
        throw new Error("Administrator MFA verification is required. Please sign in again.");
    }

    return profile.school_id;
}

function renderParentStudentLinkOptions(students, currentLinks) {
    const container = parentElement("parentLinksStudentList");

    if (!container) return;

    const linksByStudent = new Map(
        currentLinks.map(link => [
            String(link.student_id),
            normalizeParentRelationship(link.relationship)
        ])
    );

    if (!students.length) {
        container.innerHTML = `
            <div class="parent-directory-empty">
                <h3>No students found</h3>
                <p>There are no student records available in this school.</p>
            </div>
        `;

        return;
    }

    container.innerHTML = students.map(student => {
        const studentId = String(student.id);
        const isLinked = linksByStudent.has(studentId);
        const isActive = student.is_active === true;
        const relationship = linksByStudent.get(studentId) || "Parent";
        const disabled = !isActive && !isLinked;
        const details = [
            student.admission_number
                ? "Admission: " + student.admission_number
                : "",
            student.class_name
                ? "Class: " + student.class_name
                : "",
            !isActive ? "Inactive student" : ""
        ].filter(Boolean).join(" · ");

        const relationshipOptions = parentRelationshipOptions.map(option => `
            <option
                value="${escapeParentHTML(option)}"
                ${option === relationship ? "selected" : ""}
            >${escapeParentHTML(option)}</option>
        `).join("");

        return `
            <div class="parent-link-option" data-parent-link-item>
                <label class="parent-link-main">
                    <input
                        type="checkbox"
                        class="parent-link-checkbox"
                        data-student-id="${escapeParentHTML(studentId)}"
                        ${isLinked ? "checked" : ""}
                        ${disabled ? "disabled" : ""}
                    >

                    <span class="parent-link-student-details">
                        <strong>${escapeParentHTML(student.full_name || "Unnamed student")}</strong>
                        <small>${escapeParentHTML(details || "Student record")}</small>
                    </span>
                </label>

                <select
                    class="parent-link-relationship"
                    aria-label="Relationship to ${escapeParentHTML(student.full_name || "student")}"
                    ${!isLinked || disabled ? "disabled" : ""}
                >
                    ${relationshipOptions}
                </select>
            </div>
        `;
    }).join("");
}

async function openManageParentLinksModal(parentId, triggerButton) {
    const requestToken = ++adminParentLinkRequestToken;

    const parent = adminParents.find(
        item => String(item.id) === String(parentId)
    );

    const modal = parentElement("manageParentLinksModal");
    const list = parentElement("parentLinksStudentList");
    const message = parentElement("parentLinksMessage");

    if (!parent || !modal || !list) {
        alert("Parent account could not be opened.");
        return;
    }

    adminParentLinkState = {
        parentId: String(parentId),
        schoolId: "",
        currentLinkCount: 0,
        previousFocus: triggerButton || document.activeElement,
        previousBodyOverflow: document.body.style.overflow,
        loaded: false,
        isSaving: false
    };

    const saveButton = parentElement("saveParentLinks");
    if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = "Loading...";
    }

    parentElement("manageParentLinksId").value = String(parentId);
    setParentText("manageParentLinksName", parent.full_name || "Parent");
    if (message) {
        message.textContent = "";
        message.style.color = "";
    }

    list.innerHTML = `
        <div class="parents-loading">
            <div class="parents-spinner"></div>
            <span>Loading students and current links...</span>
        </div>
    `;

    modal.style.display = "block";
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    try {
        const schoolId = await getAdminParentLinkSchoolId();

        if (requestToken !== adminParentLinkRequestToken) {
            return;
        }

        adminParentLinkState.schoolId = schoolId;

        const [studentsResult, linksResult] = await Promise.all([
            nexmeshFetchAllPages(() =>
                supabaseClient
                    .from("students")
                    .select("id, full_name, admission_number, class_name, is_active")
                    .eq("school_id", schoolId)
                    .order("class_name", { ascending: true })
                    .order("full_name", { ascending: true })
                    .order("id", { ascending: true })
            ),

            supabaseClient
                .from("parent_students")
                .select("student_id, relationship")
                .eq("parent_id", parentId)
                .eq("school_id", schoolId)
        ]);

        if (requestToken !== adminParentLinkRequestToken) {
            return;
        }

        if (studentsResult.error) {
            throw studentsResult.error;
        }

        if (linksResult.error) {
            throw linksResult.error;
        }

        const students = Array.isArray(studentsResult.data)
            ? studentsResult.data
            : [];

        const currentLinks = Array.isArray(linksResult.data)
            ? linksResult.data
            : [];

        adminParentLinkState.currentLinkCount = currentLinks.length;
        adminParentLinkState.loaded = true;

        renderParentStudentLinkOptions(students, currentLinks);

        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = "Save Student Links";
        }

        const firstCheckbox = list.querySelector(
            ".parent-link-checkbox:not(:disabled)"
        );

        if (firstCheckbox) {
            firstCheckbox.focus();
        } else {
            parentElement("closeParentLinksModal")?.focus();
        }

    } catch (error) {
        if (requestToken !== adminParentLinkRequestToken) {
            return;
        }

        console.error("LOAD PARENT STUDENT LINKS ERROR:", error);

        list.innerHTML = `
            <div class="parent-directory-empty">
                <h3>Unable to load student links</h3>
                <p>Refresh the page and try again. Your existing links have not been changed.</p>
            </div>
        `;

        if (message) {
            message.textContent =
                error.message || "Unable to load student links.";
            message.style.color = "#dc2626";
        }

        if (saveButton) {
            saveButton.disabled = true;
            saveButton.textContent = "Save Student Links";
        }
    }
}

function closeManageParentLinksModal() {
    const modal = parentElement("manageParentLinksModal");

    if (!modal || adminParentLinkState.isSaving) {
        return;
    }

    adminParentLinkRequestToken += 1;
    modal.style.display = "none";
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow =
        adminParentLinkState.previousBodyOverflow || "";

    const previousFocus = adminParentLinkState.previousFocus;

    if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
    }

    adminParentLinkState = {
        parentId: "",
        schoolId: "",
        currentLinkCount: 0,
        previousFocus: null,
        previousBodyOverflow: "",
        loaded: false,
        isSaving: false
    };
}

async function saveParentStudentLinks() {
    const parentId = adminParentLinkState.parentId;
    const list = parentElement("parentLinksStudentList");
    const saveButton = parentElement("saveParentLinks");
    const message = parentElement("parentLinksMessage");

    if (
        !parentId ||
        !list ||
        !saveButton ||
        !adminParentLinkState.loaded ||
        !adminParentLinkState.schoolId ||
        adminParentLinkState.isSaving
    ) {
        return;
    }

    const selectedLinks = Array.from(
        list.querySelectorAll(".parent-link-checkbox:checked")
    ).map(checkbox => {
        const item = checkbox.closest("[data-parent-link-item]");
        const relationship = item?.querySelector(
            ".parent-link-relationship"
        );

        return {
            student_id: checkbox.dataset.studentId,
            relationship: relationship?.value || "Parent"
        };
    });

    if (
        selectedLinks.length === 0 &&
        adminParentLinkState.currentLinkCount > 0 &&
        !window.confirm(
            "This will unlink every student from this parent. Continue?"
        )
    ) {
        return;
    }

    adminParentLinkState.isSaving = true;
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    if (message) {
        message.textContent = "Saving student links securely...";
        message.style.color = "#64748b";
    }

    try {
        const {
            data,
            error
        } = await supabaseClient.functions.invoke(
            "manage-parents",
            {
                body: {
                    action: "sync_links",
                    parent_id: parentId,
                    links: selectedLinks
                }
            }
        );

        if (error) {
            console.error("SAVE PARENT STUDENT LINKS ERROR:", error);

            throw new Error(
                data?.error ||
                error.message ||
                "Student links could not be saved. Refresh the page and try again."
            );
        }

        if (!data || data.success !== true) {
            throw new Error(
                data?.error ||
                "The server did not confirm that the student links were saved."
            );
        }

        if (message) {
            message.textContent =
                `Student links saved successfully. ${data.linked_students} student(s) linked.`;
            message.style.color = "#15803d";
        }

        await loadAdminParents();

        adminParentLinkState.isSaving = false;

        window.setTimeout(() => {
            closeManageParentLinksModal();
        }, 700);

    } catch (error) {
        console.error("PARENT LINK SAVE ERROR:", error);

        if (message) {
            message.textContent =
                error.message || "Unable to save student links.";
            message.style.color = "#dc2626";
        }

        adminParentLinkState.isSaving = false;
        saveButton.disabled = !adminParentLinkState.loaded;
        saveButton.textContent = "Save Student Links";
    }
}


// ==========================================
// EVENT LISTENERS
// ==========================================

// Parent card actions
const parentsContainer = parentElement("parentsContainer");

if (parentsContainer) {
    parentsContainer.addEventListener("click", event => {
        const button = event.target.closest(
            "[data-parent-action]"
        );

        if (!button) return;

        const action = button.dataset.parentAction;
        const parentId = button.dataset.parentId;

        if (action === "edit") {
            openEditParentModal(parentId);
        }

        if (action === "links") {
            openManageParentLinksModal(parentId, button);
        }
    });
}

// Edit form
const editParentForm = parentElement("editParentForm");

if (editParentForm) {
    editParentForm.addEventListener(
        "submit",
        saveEditedParent
    );
}

// Close edit modal
[
    "closeEditParentModal",
    "cancelEditParent"
].forEach(id => {
    const button = parentElement(id);

    if (button) {
        button.addEventListener(
            "click",
            closeEditParentModal
        );
    }
});

// Close modal when clicking outside
const editParentModal = parentElement("editParentModal");

if (editParentModal) {
    editParentModal.addEventListener("click", event => {
        if (event.target === editParentModal) {
            closeEditParentModal();
        }
    });
}

// Search
const parentSearchInput = parentElement("parentSearch");

if (parentSearchInput) {
    parentSearchInput.addEventListener(
        "input",
        renderAdminParents
    );
}

// Filter
const parentFilterInput = parentElement("parentFilter");

if (parentFilterInput) {
    parentFilterInput.addEventListener(
        "change",
        renderAdminParents
    );
}

// Refresh
const refreshParentsButton = parentElement("refreshParentsButton");

if (refreshParentsButton) {
    refreshParentsButton.addEventListener(
        "click",
        loadAdminParents
    );
}

// Manage linked students modal
const manageParentLinksModal = parentElement("manageParentLinksModal");
const saveParentLinksButton = parentElement("saveParentLinks");

if (manageParentLinksModal) {
    [
        "closeParentLinksModal",
        "cancelParentLinks"
    ].forEach(id => {
        const button = parentElement(id);

        if (button && !button.dataset.initialized) {
            button.dataset.initialized = "true";
            button.addEventListener(
                "click",
                closeManageParentLinksModal
            );
        }
    });

    if (!manageParentLinksModal.dataset.initialized) {
        manageParentLinksModal.dataset.initialized = "true";

        manageParentLinksModal.addEventListener("click", event => {
            if (event.target === manageParentLinksModal) {
                closeManageParentLinksModal();
            }
        });
    }
}

if (saveParentLinksButton && !saveParentLinksButton.dataset.initialized) {
    saveParentLinksButton.dataset.initialized = "true";
    saveParentLinksButton.addEventListener(
        "click",
        saveParentStudentLinks
    );
}

const parentLinksStudentList = parentElement("parentLinksStudentList");

if (parentLinksStudentList && !parentLinksStudentList.dataset.initialized) {
    parentLinksStudentList.dataset.initialized = "true";

    parentLinksStudentList.addEventListener("change", event => {
        if (!event.target.matches(".parent-link-checkbox")) {
            return;
        }

        const item = event.target.closest("[data-parent-link-item]");
        const relationship = item?.querySelector(
            ".parent-link-relationship"
        );

        if (relationship && !event.target.disabled) {
            relationship.disabled = !event.target.checked;
        }
    });
}

document.addEventListener("keydown", event => {
    const modal = parentElement("manageParentLinksModal");

    if (
        event.key === "Escape" &&
        modal &&
        modal.style.display === "block"
    ) {
        closeManageParentLinksModal();
    }
});


// ==========================================
// START PARENT MANAGEMENT
// ==========================================

if (window.location.pathname.includes("admin-parents.html")) {
    addParentDirectoryStyles();
    loadAdminParents();
}
