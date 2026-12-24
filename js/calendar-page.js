(() => {
    "use strict";

    const root = document.getElementById("schoolCalendarApp");

    if (!root || typeof supabaseClient === "undefined") {
        return;
    }

    const role = document.body.dataset.calendarRole || "";
    const isAdmin = role === "admin";
    const schoolTimeZone = "Africa/Nairobi";
    const columns = [
        "id",
        "title",
        "description",
        "event_date",
        "start_time",
        "end_time",
        "location",
        "category"
    ].join(",");

    const allowedCategories = [
        "General",
        "Academic",
        "Examination",
        "Sports",
        "Meeting",
        "Holiday",
        "Event"
    ];

    let schoolId = null;
    let events = [];
    let editingEventId = null;
    let previousEditorFocus = null;

    function getSchoolTodayKey() {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: schoolTimeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).formatToParts(new Date());

        const values = Object.fromEntries(
            parts.map(part => [part.type, part.value])
        );

        return `${values.year}-${values.month}-${values.day}`;
    }

    function dateFromKey(value) {
        const [year, month, day] = value.split("-").map(Number);
        return new Date(year, month - 1, day);
    }

    function keyFromDate(value) {
        return [
            value.getFullYear(),
            String(value.getMonth() + 1).padStart(2, "0"),
            String(value.getDate()).padStart(2, "0")
        ].join("-");
    }

    function formatDate(value, options) {
        return dateFromKey(value).toLocaleDateString(
            "en-KE",
            options || {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric"
            }
        );
    }

    function formatTime(value) {
        if (!value) return "";

        const [hourText, minuteText] = value.split(":");
        const hour = Number(hourText);
        const minute = Number(minuteText);

        if (
            !Number.isInteger(hour) ||
            !Number.isInteger(minute) ||
            hour < 0 ||
            hour > 23 ||
            minute < 0 ||
            minute > 59
        ) {
            return value;
        }

        const period = hour >= 12 ? "PM" : "AM";
        const displayHour = hour % 12 || 12;

        return `${displayHour}:${String(minute).padStart(2, "0")} ${period}`;
    }

    function formatEventTime(event) {
        if (!event.start_time && !event.end_time) {
            return "Time to be confirmed";
        }

        if (event.start_time && event.end_time) {
            return `${formatTime(event.start_time)} – ${formatTime(event.end_time)}`;
        }

        return formatTime(event.start_time || event.end_time);
    }

    function message(text, type) {
        const element = document.getElementById("calendarMessage");

        if (!element) return;

        element.textContent = text;
        element.className = "calendar-message " + (type || "");
        element.hidden = !text;
        element.setAttribute("role", type === "error" ? "alert" : "status");
    }

    function element(id) {
        return document.getElementById(id);
    }

    function createEventCard(event) {
        const card = document.createElement("article");
        card.className = "calendar-event-card";

        const top = document.createElement("div");
        top.className = "calendar-event-top";

        const category = document.createElement("span");
        category.className = "calendar-category";
        category.textContent = event.category || "General";

        const dateLabel = document.createElement("span");
        dateLabel.className = "calendar-event-date";
        dateLabel.textContent = formatDate(event.event_date, {
            day: "numeric",
            month: "short",
            year: "numeric"
        });

        top.append(category, dateLabel);

        const heading = document.createElement("h3");
        heading.textContent = event.title || "Untitled event";

        const meta = document.createElement("p");
        meta.className = "calendar-event-meta";
        meta.textContent =
            formatEventTime(event) +
            (event.location ? " · " + event.location : "");

        card.append(top, heading, meta);

        if (event.description) {
            const description = document.createElement("p");
            description.className = "calendar-event-description";
            description.textContent = event.description;
            card.append(description);
        }

        if (isAdmin) {
            const actions = document.createElement("div");
            actions.className = "calendar-event-actions";

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.className = "calendar-button calendar-button-light";
            editButton.textContent = "Edit";
            editButton.addEventListener("click", () => openEditor(event));

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "calendar-button calendar-button-danger";
            deleteButton.textContent = "Delete";
            deleteButton.addEventListener("click", () => deleteEvent(event));

            actions.append(editButton, deleteButton);
            card.append(actions);
        }

        return card;
    }

    function renderEventList(container, selectedEvents, emptyMessage) {
        container.replaceChildren();

        if (!selectedEvents.length) {
            const empty = document.createElement("p");
            empty.className = "calendar-empty";
            empty.textContent = emptyMessage;
            container.append(empty);
            return;
        }

        selectedEvents.forEach(event => {
            container.append(createEventCard(event));
        });
    }

    function renderCalendar() {
        const monthLabel = element("calendarMonthLabel");
        const daysGrid = element("calendarDays");
        const selectedDateLabel = element("selectedDateLabel");
        const selectedEventsBox = element("selectedDateEvents");
        const upcomingBox = element("upcomingEvents");

        if (!monthLabel || !daysGrid || !selectedDateLabel ||
            !selectedEventsBox || !upcomingBox) {
            return;
        }

        monthLabel.textContent = month.toLocaleDateString("en-KE", {
            month: "long",
            year: "numeric"
        });

        daysGrid.replaceChildren();

        ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(day => {
            const label = document.createElement("span");
            label.className = "calendar-weekday";
            label.textContent = day;
            daysGrid.append(label);
        });

        const firstDay = new Date(
            month.getFullYear(),
            month.getMonth(),
            1
        ).getDay();

        const daysInMonth = new Date(
            month.getFullYear(),
            month.getMonth() + 1,
            0
        ).getDate();

        const today = getSchoolTodayKey();

        for (let index = 0; index < firstDay; index += 1) {
            const blank = document.createElement("span");
            blank.className = "calendar-day calendar-day-empty";
            blank.setAttribute("aria-hidden", "true");
            daysGrid.append(blank);
        }

        for (let day = 1; day <= daysInMonth; day += 1) {
            const dayKey = keyFromDate(new Date(
                month.getFullYear(),
                month.getMonth(),
                day
            ));

            const button = document.createElement("button");
            button.type = "button";
            button.className = "calendar-day";
            button.textContent = String(day);
            button.setAttribute(
                "aria-label",
                formatDate(dayKey, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric"
                })
            );

            if (dayKey === today) button.classList.add("is-today");
            if (dayKey === selectedDate) button.classList.add("is-selected");

            if (events.some(event => event.event_date === dayKey)) {
                button.classList.add("has-events");
            }

            button.addEventListener("click", () => {
                selectedDate = dayKey;
                renderCalendar();
            });

            daysGrid.append(button);
        }

        selectedDateLabel.textContent = formatDate(selectedDate);

        const chosenEvents = events
            .filter(event => event.event_date === selectedDate)
            .sort((left, right) =>
                String(left.start_time || "").localeCompare(
                    String(right.start_time || "")
                )
            );

        renderEventList(
            selectedEventsBox,
            chosenEvents,
            "No events scheduled for this day."
        );

        const futureEvents = events
            .filter(event => event.event_date >= today)
            .sort((left, right) =>
                left.event_date.localeCompare(right.event_date) ||
                String(left.start_time || "").localeCompare(
                    String(right.start_time || "")
                )
            )
            .slice(0, 6);

        renderEventList(
            upcomingBox,
            futureEvents,
            "There are no upcoming events."
        );
    }

    async function loadEvents() {
        message("Loading school events…");

        const pageSize = 500;
        let offset = 0;
        const allEvents = [];

        while (true) {
            const result = await supabaseClient
                .from("school_events")
                .select(columns)
                .eq("school_id", schoolId)
                .order("event_date", { ascending: true })
                .order("start_time", { ascending: true })
                .range(offset, offset + pageSize - 1);

            if (result.error) {
                throw result.error;
            }

            const page = result.data || [];
            allEvents.push(...page);

            if (page.length < pageSize) {
                break;
            }

            offset += page.length;
        }

        events = allEvents;
        message("");
        renderCalendar();
    }

    function openEditor(event) {
        const editor = element("calendarEditor");
        const form = element("calendarEventForm");

        if (!editor || !form) return;

        previousEditorFocus = document.activeElement;
        editingEventId = event ? event.id : null;

        form.reset();

        element("eventTitle").value = event?.title || "";
        element("eventDate").value = event?.event_date || selectedDate;
        element("eventDescription").value = event?.description || "";
        element("eventCategory").value = event?.category || "General";
        element("eventStartTime").value =
            event?.start_time ? event.start_time.slice(0, 5) : "";
        element("eventEndTime").value =
            event?.end_time ? event.end_time.slice(0, 5) : "";
        element("eventLocation").value = event?.location || "";

        element("calendarEditorTitle").textContent =
            editingEventId ? "Edit school event" : "Add school event";

        element("saveCalendarEvent").textContent =
            editingEventId ? "Save changes" : "Create event";

        editor.hidden = false;
        element("eventTitle").focus();
    }

    function closeEditor() {
        const editor = element("calendarEditor");

        if (!editor) return;

        editor.hidden = true;
        editingEventId = null;

        if (previousEditorFocus &&
            typeof previousEditorFocus.focus === "function") {
            previousEditorFocus.focus();
        }

        previousEditorFocus = null;
    }

    async function saveEvent(event) {
        event.preventDefault();

        const payload = {
            title: element("eventTitle").value.trim(),
            event_date: element("eventDate").value,
            description: element("eventDescription").value.trim() || null,
            category: element("eventCategory").value,
            start_time: element("eventStartTime").value || null,
            end_time: element("eventEndTime").value || null,
            location: element("eventLocation").value.trim() || null
        };

        if (!payload.title || payload.title.length > 160 ||
            !/^\d{4}-\d{2}-\d{2}$/.test(payload.event_date)) {
            message(
                "Enter a valid event title (up to 160 characters) and date.",
                "error"
            );
            return;
        }

        if (!allowedCategories.includes(payload.category)) {
            message("Choose a valid event category.", "error");
            return;
        }

        if ((payload.description || "").length > 2000 ||
            (payload.location || "").length > 180) {
            message(
                "The description or location is longer than allowed.",
                "error"
            );
            return;
        }

        if (payload.start_time && payload.end_time &&
            payload.end_time <= payload.start_time) {
            message("The end time must be later than the start time.", "error");
            return;
        }

        const saveButton = element("saveCalendarEvent");
        const wasEditing = Boolean(editingEventId);

        saveButton.disabled = true;
        saveButton.textContent = "Saving…";

        try {
            let result;

            if (wasEditing) {
                result = await supabaseClient
                    .from("school_events")
                    .update(payload)
                    .eq("id", editingEventId)
                    .eq("school_id", schoolId)
                    .select("id")
                    .maybeSingle();
            } else {
                result = await supabaseClient
                    .from("school_events")
                    .insert({
                        ...payload,
                        school_id: schoolId
                    })
                    .select("id")
                    .single();
            }

            if (result.error) throw result.error;

            if (!result.data?.id) {
                throw new Error(
                    "The event was not saved. It may have been removed or your access may have changed."
                );
            }

            selectedDate = payload.event_date;
            const selected = dateFromKey(selectedDate);
            month = new Date(
                selected.getFullYear(),
                selected.getMonth(),
                1
            );

            closeEditor();

            try {
                await loadEvents();
                message(
                    wasEditing
                        ? "Event updated successfully."
                        : "Event created successfully.",
                    "success"
                );
            } catch (refreshError) {
                console.error("CALENDAR REFRESH AFTER SAVE ERROR:", refreshError);
                message(
                    "The event was saved, but the calendar could not refresh. Reload the page to see the latest events.",
                    "error"
                );
            }

        } catch (error) {
            console.error("CALENDAR EVENT SAVE ERROR:", error);
            message(
                error.message || "The event could not be saved.",
                "error"
            );

        } finally {
            saveButton.disabled = false;
            saveButton.textContent = editingEventId
                ? "Save changes"
                : "Create event";
        }
    }

    async function deleteEvent(event) {
        if (!window.confirm(
            `Delete "${event.title}" from the school calendar?`
        )) {
            return;
        }

        try {
            const result = await supabaseClient
                .from("school_events")
                .delete()
                .eq("id", event.id)
                .eq("school_id", schoolId)
                .select("id")
                .maybeSingle();

            if (result.error) throw result.error;

            if (!result.data?.id) {
                throw new Error(
                    "The event could not be found or you no longer have permission to delete it."
                );
            }

            try {
                await loadEvents();
                message("Event deleted.", "success");
            } catch (refreshError) {
                console.error("CALENDAR REFRESH AFTER DELETE ERROR:", refreshError);
                message(
                    "The event was deleted, but the calendar could not refresh. Reload the page to see the latest events.",
                    "error"
                );
            }

        } catch (error) {
            console.error("CALENDAR EVENT DELETE ERROR:", error);
            message(
                error.message || "The event could not be deleted.",
                "error"
            );
        }
    }

    async function initialize() {
        try {
            if (isAdmin && window.nexmeshAdminAccessPromise) {
                const authorized = await window.nexmeshAdminAccessPromise;

                if (!authorized) return;
            }

            const {
                data: { user },
                error: authError
            } = await supabaseClient.auth.getUser();

            if (authError || !user) {
                window.location.replace("login.html");
                return;
            }

            const {
                data: profile,
                error: profileError
            } = await supabaseClient
                .from("profiles")
                .select("id, role, school_id, is_active")
                .eq("id", user.id)
                .maybeSingle();

            if (profileError || !profile ||
                profile.is_active !== true || !profile.school_id) {
                await supabaseClient.auth.signOut();
                window.location.replace("login.html");
                return;
            }

            if (profile.role !== role) {
                message(
                    "This calendar is not available for your account type.",
                    "error"
                );
                return;
            }

            schoolId = profile.school_id;

            if (isAdmin) {
                const {
                    data: assurance,
                    error: assuranceError
                } = await supabaseClient.auth.mfa
                    .getAuthenticatorAssuranceLevel();

                if (assuranceError ||
                    assurance?.currentLevel !== "aal2") {
                    message(
                        "Administrator MFA verification is required. Please sign in again.",
                        "error"
                    );
                    return;
                }
            }

            if (role === "teacher") {
                const {
                    data: teacher,
                    error: teacherError
                } = await supabaseClient
                    .from("teachers")
                    .select("id, is_active")
                    .eq("id", user.id)
                    .eq("school_id", schoolId)
                    .maybeSingle();

                if (teacherError || !teacher ||
                    teacher.is_active !== true) {
                    message(
                        "Your teacher account is inactive or unavailable.",
                        "error"
                    );
                    return;
                }
            }

            if (role === "student") {
                const {
                    data: student,
                    error: studentError
                } = await supabaseClient
                    .from("students")
                    .select("id, is_active")
                    .eq("user_id", user.id)
                    .eq("school_id", schoolId)
                    .maybeSingle();

                if (studentError || !student ||
                    student.is_active !== true) {
                    message(
                        "Your student account is inactive or unavailable.",
                        "error"
                    );
                    return;
                }
            }

            if (isAdmin) {
                element("addCalendarEvent").hidden = false;
                element("addCalendarEvent").addEventListener(
                    "click",
                    () => openEditor(null)
                );

                element("closeCalendarEditor").addEventListener(
                    "click",
                    closeEditor
                );

                element("cancelCalendarEvent").addEventListener(
                    "click",
                    closeEditor
                );

                element("calendarEditor").addEventListener(
                    "click",
                    event => {
                        if (event.target === element("calendarEditor")) {
                            closeEditor();
                        }
                    }
                );

                element("calendarEventForm").addEventListener(
                    "submit",
                    saveEvent
                );
            }

            element("previousMonth").addEventListener("click", () => {
                month = new Date(
                    month.getFullYear(),
                    month.getMonth() - 1,
                    1
                );
                renderCalendar();
            });

            element("nextMonth").addEventListener("click", () => {
                month = new Date(
                    month.getFullYear(),
                    month.getMonth() + 1,
                    1
                );
                renderCalendar();
            });

            element("todayMonth").addEventListener("click", () => {
                const today = dateFromKey(getSchoolTodayKey());
                month = new Date(
                    today.getFullYear(),
                    today.getMonth(),
                    1
                );
                selectedDate = getSchoolTodayKey();
                renderCalendar();
            });

            await loadEvents();

        } catch (error) {
            console.error("CALENDAR INITIALIZATION ERROR:", error);
            message(
                error.message || "Unable to load the school calendar.",
                "error"
            );
        }
    }

    const today = dateFromKey(getSchoolTodayKey());
    let month = new Date(today.getFullYear(), today.getMonth(), 1);
    let selectedDate = getSchoolTodayKey();

    initialize();
})();
