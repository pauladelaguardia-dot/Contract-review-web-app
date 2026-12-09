// ---------- Feedback form ----------
// Kept separate from app.js so the contract review flow is untouched.
// Submissions are inserted into the Supabase table "feedback" (insert-only RLS).
(() => {
  const SEND_ERROR = "Your feedback couldn't be sent. Please try again.";

  // Receives { rating, comment, name, email }. Resolves on success, rejects on failure.
  async function submitFeedback(payload) {
    if (!window.supabaseRest || !supabaseRest.configured) {
      console.error("[feedback] Supabase is not configured (config.js).");
      throw new Error(SEND_ERROR);
    }
    try {
      await supabaseRest.insert("feedback", {
        rating: payload.rating,
        feedback: payload.comment,
        name: payload.name,
        email: payload.email,
      });
    } catch (err) {
      console.error("[feedback] Insert failed:", err);
      throw new Error(SEND_ERROR); // friendly message; details stay in the console
    }
  }

  // ---------- Elements ----------
  const $ = (id) => document.getElementById(id);

  const openBtn = $("feedback-open");
  const dialog = $("feedback-dialog");
  const closeBtn = $("feedback-close");
  const cancelBtn = $("feedback-cancel");
  const doneBtn = $("feedback-done");
  const form = $("feedback-form");
  const fields = $("feedback-fields");
  const banner = $("feedback-banner");
  const bannerText = $("feedback-banner-text");
  const submitBtn = $("feedback-submit");
  const submitLabel = submitBtn.querySelector(".feedback-submit__label");
  const success = $("feedback-success");

  const ratingField = $("rating-field");
  const ratingInputs = form.querySelectorAll('input[name="rating"]');
  const ratingError = $("rating-error");
  const comment = $("feedback-comment");
  const commentError = $("feedback-comment-error");
  const commentCount = $("feedback-comment-count");
  const nameInput = $("feedback-name");
  const email = $("feedback-email");
  const emailError = $("feedback-email-error");

  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let submitting = false;

  // ---------- Open / close ----------
  function resetForm() {
    form.reset();
    clearErrors();
    banner.hidden = true;
    updateCount();
    form.hidden = false;
    success.hidden = true;
  }

  function openDialog() {
    if (!success.hidden) resetForm(); // start fresh after a successful send
    dialog.showModal();
    (form.querySelector('input[name="rating"]:checked') || ratingInputs[0]).focus();
  }

  function closeDialog() {
    if (submitting) return; // keep the request visible until it finishes
    dialog.close();
  }

  openBtn.addEventListener("click", openDialog);
  [closeBtn, cancelBtn, doneBtn].forEach((btn) => btn.addEventListener("click", closeDialog));

  // Esc closes, except while sending
  dialog.addEventListener("cancel", (e) => {
    if (submitting) e.preventDefault();
  });
  // Clicking the backdrop closes
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) closeDialog();
  });
  // Return focus to the button that opened it
  dialog.addEventListener("close", () => openBtn.focus());

  // ---------- Validation ----------
  function setError(errorEl, inputs, message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    inputs.forEach((i) => i.setAttribute("aria-invalid", "true"));
  }

  function clearError(errorEl, inputs) {
    errorEl.hidden = true;
    errorEl.textContent = "";
    inputs.forEach((i) => i.removeAttribute("aria-invalid"));
  }

  function clearErrors() {
    clearError(ratingError, ratingInputs);
    ratingField.classList.remove("is-invalid");
    clearError(commentError, [comment]);
    clearError(emailError, [email]);
  }

  // Only whole numbers 1–5 count as a rating, whatever the radio value says
  function selectedRating() {
    const checked = form.querySelector('input[name="rating"]:checked');
    const value = checked ? Number(checked.value) : NaN;
    return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
  }

  // Returns the first invalid control, or null when the form is valid.
  function validate() {
    clearErrors();
    let firstInvalid = null;

    if (!selectedRating()) {
      setError(ratingError, ratingInputs, "Choose a rating from 1 to 5.");
      ratingField.classList.add("is-invalid");
      firstInvalid = firstInvalid || ratingInputs[0];
    }
    if (!comment.value.trim()) {
      setError(commentError, [comment], "Please write your feedback.");
      firstInvalid = firstInvalid || comment;
    } else if (comment.value.trim().length > comment.maxLength) {
      setError(commentError, [comment], `Please keep your feedback under ${comment.maxLength} characters.`);
      firstInvalid = firstInvalid || comment;
    }
    const emailValue = email.value.trim();
    if (emailValue && (emailValue.length > email.maxLength || !EMAIL_PATTERN.test(emailValue))) {
      setError(emailError, [email], "Enter a valid email address, or leave it empty.");
      firstInvalid = firstInvalid || email;
    }
    return firstInvalid;
  }

  // Clear each error as soon as it is fixed
  ratingInputs.forEach((input) =>
    input.addEventListener("change", () => {
      clearError(ratingError, ratingInputs);
      ratingField.classList.remove("is-invalid");
    })
  );
  comment.addEventListener("input", () => {
    if (comment.value.trim()) clearError(commentError, [comment]);
    updateCount();
  });
  email.addEventListener("input", () => clearError(emailError, [email]));

  function updateCount() {
    commentCount.textContent = `${comment.value.length} / ${comment.maxLength}`;
  }

  // ---------- Submit ----------
  function setSubmitting(value) {
    submitting = value;
    fields.disabled = value;
    submitBtn.disabled = value;
    cancelBtn.disabled = value;
    closeBtn.disabled = value;
    submitBtn.classList.toggle("is-loading", value);
    submitBtn.setAttribute("aria-busy", String(value));
    submitLabel.textContent = value ? "Sending…" : "Send feedback";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitting) return; // no duplicate submissions

    banner.hidden = true;
    const firstInvalid = validate();
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    const payload = {
      rating: selectedRating(),
      comment: comment.value.trim(),
      name: nameInput.value.trim() || null,
      email: email.value.trim() || null,
    };

    setSubmitting(true);
    try {
      await submitFeedback(payload);
      form.hidden = true;
      success.hidden = false;
      doneBtn.focus();
    } catch (err) {
      // Keep everything the user typed so they can try again
      bannerText.textContent = err.message || SEND_ERROR;
      banner.hidden = false;
    } finally {
      setSubmitting(false);
      if (!banner.hidden) submitBtn.focus();
    }
  });

  updateCount();
})();
