// 1. Accessible Show / Hide Password toggle
document.querySelectorAll(".toggle-password").forEach((button) => {
  button.addEventListener("click", () => {
    const input = button.previousElementSibling;
    /**
     *  ? if Type password:  *****
     *  * if Type text: revealtext
     */
    const showPassword = input.type === "password";

    input.type = showPassword ? "text" : "password";
    button.setAttribute("aria-pressed", String(showPassword));
    button.setAttribute(
      "aria-label",
      showPassword ? "Hide password" : "Show password",
    );
    button.textContent = showPassword ? "Hide" : "Show"; // it's defaulted textContent to Show first
  });
});

// 2. Validate a single input using native Constraint Validation API
function checkField(input) {
  const errorBox = input.closest(".field").querySelector(".error-text");
  if (input.validity.valid) {
    errorBox.textContent = "";
    return true;
  } else if (input.validity.valueMissing) {
    errorBox.textContent = "This field is required.";
  } else if (input.validity.typeMismatch) {
    errorBox.textContent = "Please enter a valid email address.";
  } else if (input.validity.tooShort) {
    errorBox.textContent = `Password must be at least ${input.minLength} characters.`;
  }
  setTimeout(() => {
    errorBox.textContent = "";
  }, 2000);
  return false;
}

// Validate on blur (when user leaves field) and clear errors as they fix them
document.querySelectorAll("input").forEach((input) => {
  input.addEventListener("blur", () => checkField(input));

  input.addEventListener("input", () => {
    const hasError = input
      .closest(".field")
      .querySelector(".error-text").textContent;
    if (hasError) checkField(input);
  });
});

// 3. Handle form submission (practice demo using localStorage)
const form = document.querySelector("[data-auth-form]");
const statusBanner = document.querySelector(".status-banner");

if (form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const inputs = [...form.querySelectorAll("input")];
    const isFormValid = inputs.map(checkField).every(Boolean);

    if (!isFormValid) {
      inputs.find((input) => !input.validity.valid)?.focus();
      return;
    }

    const data = Object.fromEntries(new FormData(form));
    const mode = form.dataset.authForm;

    if (mode === "signup") {
      await signUp(data);
      form.reset();
    } else {
      await signIn(data);
    }
    setTimeout(() => {
      statusBanner.textContent = "";
    }, 3000);
  });
}
const baseUrl = "http://localhost:3000";

async function signUp(data) {
  const submitBtn = form.querySelector('[type="submit"]');
  submitBtn.disabled = true;
  try {
    const response = await fetch(`${baseUrl}/api/v1/auth/sign-up`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(`${result.message}` || "Could not create account.");
    }

    statusBanner.style.color = "var(--success)";
    statusBanner.textContent =
      result.message || "Account created! Redirecting...";

    setTimeout(() => {
      window.location.href = "login.html";
    }, 1000);
  } catch (error) {
    statusBanner.style.color = "var(--error)";
    statusBanner.textContent =
      error.message || "Network error. Please try again.";
    form.reset();
  } finally {
    submitBtn.disabled = false;
  }
}

async function signIn(data) {
  const submitBtn = form.querySelector('[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;
  try {
    const response = await fetch(`${baseUrl}/api/v1/auth/sign-in`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include", // Ensures browser stores/sends HttpOnly cookies
      body: JSON.stringify(data),
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(`${result.message}` || "Invalid email or password.");
    }
    statusBanner.style.color = "var(--success)";
    statusBanner.textContent = result.message || "Signed in! Redirecting...";

    // Redirect to your app's home/dashboard page after sign-in
    setTimeout(() => {
      window.location.href = "index.html";
    }, 800);
  } catch (error) {
    console.log(error.message);
    statusBanner.style.color = "var(--error)";
    statusBanner.textContent = error.message;
    form.reset();
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function redirectIfAuthenticated() {
  const isAuthPage = Boolean(document.querySelector("[data-auth-form]"));
  if (!isAuthPage) return;

  try {
    const response = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: "GET",
      credentials: "include",
    });

    console.log(response);

    if (response.ok) {
      window.location.replace("./index.html");
    }
  } catch (error) {
    console.error("Session check failed:", error);
  }
}

document.addEventListener("DOMContentLoaded", redirectIfAuthenticated);

window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    redirectIfAuthenticated();
  }
});

function enableAmbientParticles() {
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  );
  if (prefersReducedMotion.matches) return;

  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
  const pointer = { x: 0, y: 0, active: false };
  const particles = [
    {
      x: window.innerWidth * 0.2,
      y: window.innerHeight * 0.23,
      anchorX: 0.2,
      anchorY: 0.23,
      driftX: 74,
      driftY: 58,
      speedX: 0.00024,
      speedY: 0.00019,
      phaseX: 0.4,
      phaseY: 2.1,
      radius: 290,
      cssX: "--particle-one-x",
      cssY: "--particle-one-y",
    },
    {
      x: window.innerWidth * 0.8,
      y: window.innerHeight * 0.77,
      anchorX: 0.8,
      anchorY: 0.77,
      driftX: 92,
      driftY: 70,
      speedX: 0.0002,
      speedY: 0.00023,
      phaseX: 2.7,
      phaseY: 0.8,
      radius: 320,
      cssX: "--particle-two-x",
      cssY: "--particle-two-y",
    },
  ];

  let previousTime = 0;

  function animateParticles(time) {
    const elapsed = previousTime
      ? Math.min((time - previousTime) / 1000, 0.05)
      : 1 / 60;
    previousTime = time;
    const followDelay = 1 - Math.exp(-elapsed / 0.55);

    particles.forEach((particle) => {
      const naturalX =
        window.innerWidth * particle.anchorX +
        Math.sin(time * particle.speedX + particle.phaseX) * particle.driftX;
      const naturalY =
        window.innerHeight * particle.anchorY +
        Math.cos(time * particle.speedY + particle.phaseY) * particle.driftY;

      let pull = 0;
      if (pointer.active) {
        const distance = Math.hypot(
          pointer.x - particle.x,
          pointer.y - particle.y,
        );
        pull = Math.max(0, 1 - distance / particle.radius) * 0.82;
      }

      const targetX = naturalX + (pointer.x - naturalX) * pull;
      const targetY = naturalY + (pointer.y - naturalY) * pull;

      particle.x += (targetX - particle.x) * followDelay;
      particle.y += (targetY - particle.y) * followDelay;

      document.body.style.setProperty(particle.cssX, `${particle.x}px`);
      document.body.style.setProperty(particle.cssY, `${particle.y}px`);
    });

    window.requestAnimationFrame(animateParticles);
  }

  if (canHover.matches) {
    window.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.active = true;
      },
      { passive: true },
    );

    document.body.addEventListener("pointerleave", () => {
      pointer.active = false;
    });

    window.addEventListener("blur", () => {
      pointer.active = false;
    });
  }

  window.requestAnimationFrame(animateParticles);
}

enableAmbientParticles();
