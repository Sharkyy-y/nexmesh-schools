
// ==========================================
// NEXMESH SCHOOLS
// PARENT PASSWORD CHANGE
// ==========================================

document.addEventListener("DOMContentLoaded", () => {

    const form = document.getElementById("parentChangePasswordForm");

    if (!form) return;

    const currentPasswordInput =
        document.getElementById("parentCurrentPassword");

    const newPasswordInput =
        document.getElementById("parentNewPassword");

    const confirmPasswordInput =
        document.getElementById("parentConfirmPassword");

    const submitButton =
        document.getElementById("parentChangePasswordButton");

    const message =
        document.getElementById("parentPasswordMessage");

    function showMessage(text, success = false) {
        message.textContent = text;
        message.style.color = success ? "#15803d" : "#dc2626";
    }

    form.addEventListener("submit", async event => {

        event.preventDefault();

        const currentPassword = currentPasswordInput.value;
        const newPassword = newPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        if (newPassword.length < 15) {
            showMessage("Your new password must contain at least 15 characters.");
            return;
        }

        if (newPassword !== confirmPassword) {
            showMessage("The new passwords do not match.");
            return;
        }

        if (currentPassword === newPassword) {
            showMessage("Your new password must be different from your current password.");
            return;
        }

        submitButton.disabled = true;
        submitButton.textContent = "Updating...";
        message.textContent = "";

        try {

            // GET CURRENT AUTHENTICATED USER

            const {
                data: { user },
                error: userError
            } = await supabaseClient.auth.getUser();

            if (userError || !user) {
                throw new Error("Your session has expired. Please log in again.");
            }

            if (!user.email) {
                throw new Error("Your account does not have a registered email address.");
            }

            // VERIFY THAT THIS IS A PARENT ACCOUNT

            const { data: profile, error: profileError } =
                await supabaseClient
                    .from("profiles")
                    .select("role, is_active, school_id")
                    .eq("id", user.id)
                    .maybeSingle();

            if (
                profileError ||
                !profile ||
                profile.role !== "parent" ||
                profile.is_active !== true ||
                !profile.school_id
            ) {
                throw new Error("Your active parent account could not be verified.");
            }

            // VERIFY THE CURRENT PASSWORD AND CONFIRM THE SAME USER REAUTHENTICATED.

            const {
                data: reauthenticated,
                error: loginError
            } = await supabaseClient.auth.signInWithPassword({
                email: user.email,
                password: currentPassword
            });

            if (
                loginError ||
                reauthenticated?.user?.id !== user.id
            ) {
                throw new Error("Your current password is incorrect or the account session changed.");
            }

            // UPDATE PASSWORD THROUGH SUPABASE AUTH

            const { error: updateError } =
                await supabaseClient.auth.updateUser({
                    password: newPassword
                });

            if (updateError) {
                throw updateError;
            }

            // Keep this browser signed in, but revoke other active sessions.
            const { error: otherSessionsError } =
                await supabaseClient.auth.signOut({ scope: "others" });

            // CLEAR FORM AFTER SUCCESS

            form.reset();

            if (otherSessionsError) {
                console.warn(
                    "Parent password changed, but other sessions could not be revoked:",
                    otherSessionsError
                );

                message.style.color = "#b45309";
                message.textContent =
                    "Your password was updated, but we could not confirm that other devices were signed out. Contact your school administrator if you notice unfamiliar activity.";
            } else {
                showMessage(
                    "Your password has been updated. Other devices will need to sign in again when their current sessions expire.",
                    true
                );
            }

        } catch (error) {

            console.error("PARENT PASSWORD UPDATE ERROR:", error);

            showMessage(
                error.message || "Unable to update your password."
            );

        } finally {

            submitButton.disabled = false;
            submitButton.textContent = "Update Password";

        }

    });

});
