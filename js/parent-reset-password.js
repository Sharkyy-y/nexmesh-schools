
document.addEventListener("DOMContentLoaded", () => {

    const form = document.getElementById("parentResetPasswordForm");
    const newPasswordInput = document.getElementById("parentResetNewPassword");
    const confirmPasswordInput = document.getElementById("parentResetConfirmPassword");
    const button = document.getElementById("parentResetPasswordButton");
    const message = document.getElementById("parentResetPasswordMessage");

    if (!form) return;

    let recoverySessionReady = false;
    let recoveryUserId = null;

    form.hidden = true;

    message.style.color = "#dc2626";
    message.textContent =
        "Please open the password recovery link sent to your email.";

    if (typeof supabaseClient === "undefined") {
        message.textContent =
            "Unable to connect to the account service. Please refresh the page.";
        return;
    }

    // Detect a valid password recovery session.
    supabaseClient.auth.onAuthStateChange((event, session) => {

        if (event === "PASSWORD_RECOVERY" && session?.user) {

            recoverySessionReady = true;
            recoveryUserId = session.user.id;

            form.hidden = false;

            message.style.color = "#15803d";
            message.textContent =
                "Recovery link verified. You can now set your new password.";

        }

    });

    form.addEventListener("submit", async (event) => {

        event.preventDefault();

        if (!recoverySessionReady) {
            message.style.color = "#dc2626";
            message.textContent =
                "Your recovery session is invalid or expired. Please request a new recovery link.";
            return;
        }

        const newPassword = newPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        if (newPassword.length < 15) {
            message.textContent =
                "Your new password must contain at least 15 characters.";
            return;
        }

        if (newPassword !== confirmPassword) {
            message.textContent =
                "The passwords do not match.";
            return;
        }

        button.disabled = true;
        button.textContent = "Updating...";
        message.textContent = "";

        try {

            const { data: sessionData, error: sessionError } =
                await supabaseClient.auth.getSession();

            if (sessionError) throw sessionError;

            const session = sessionData.session;

            if (!session || session.user.id !== recoveryUserId) {
                throw new Error(
                    "Your recovery session has expired. Please request a new link."
                );
            }

            // Confirm that this account belongs to a parent.
            const { data: profile, error: profileError } =
                await supabaseClient
                    .from("profiles")
                    .select("role, is_active, school_id")
                    .eq("id", session.user.id)
                    .maybeSingle();

            if (profileError) throw profileError;

            if (
                !profile ||
                profile.role !== "parent" ||
                profile.is_active !== true ||
                !profile.school_id
            ) {
                throw new Error(
                    "This recovery page is only available to active parent accounts."
                );
            }

            // Update the password only for the verified recovery-session user.
            const { error: updateError } =
                await supabaseClient.auth.updateUser({
                    password: newPassword
                });

            if (updateError) throw updateError;

            recoverySessionReady = false;
            recoveryUserId = null;
            form.reset();
            form.hidden = true;

            // Revoke all active sessions after a recovery-driven password reset.
            const { error: globalSignOutError } =
                await supabaseClient.auth.signOut();

            if (globalSignOutError) {
                // A failed global sign-out can leave this browser session active.
                // Clear this device locally even if the server cannot revoke others.
                const { error: localSignOutError } =
                    await supabaseClient.auth.signOut({ scope: "local" });

                message.style.color = "#b45309";
                message.textContent = localSignOutError
                    ? "Your password was updated, but this browser could not be signed out automatically. Close this page and contact your school administrator."
                    : "Your password was updated and this browser was signed out. We could not confirm that other devices were signed out, so contact your school administrator if you notice unfamiliar activity.";
                return;
            }

            message.style.color = "#15803d";
            message.textContent =
                "Your password has been updated successfully. All active sessions have been signed out. You can now sign in again.";

        } catch (error) {

            console.error("PARENT PASSWORD RESET ERROR:", error);

            message.style.color = "#dc2626";
            message.textContent =
                error.message || "Unable to update your password. Please try again.";

        } finally {

            button.disabled = false;
            button.textContent = "Update Password";

        }

    });

});
