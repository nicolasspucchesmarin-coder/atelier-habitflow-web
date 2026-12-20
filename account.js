import { getUser, handleAuthCallback, login, logout, onAuthChange, signup } from "@netlify/identity";

const dialog = document.getElementById("accountDialog");
const form = document.getElementById("accountForm");
const greeting = document.getElementById("accountGreeting");
const openButton = document.getElementById("openAccount");
const logoutButton = document.getElementById("logoutAccount");
const closeButton = document.getElementById("closeAccount");
const switchButton = document.getElementById("switchAccount");
const submitButton = document.getElementById("submitAccount");
const nameField = document.getElementById("accountNameField");
const nameInput = document.getElementById("accountName");
const emailInput = document.getElementById("accountEmail");
const passwordInput = document.getElementById("accountPassword");
const message = document.getElementById("accountMessage");
const status = document.getElementById("accountStatus");
let creatingAccount = false;

function renderUser(user) {
  const name = user?.name?.trim() || user?.email?.split("@")[0];
  greeting.textContent = user ? (name ? `¡Hola, ${name}!` : "¡Hola!") : "";
  openButton.hidden = Boolean(user);
  logoutButton.hidden = !user;
  status.textContent = "";
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.toggleAttribute("data-error", isError);
}

function setMode(signupMode) {
  creatingAccount = signupMode;
  document.getElementById("accountTitle").textContent = signupMode ? "Crear cuenta" : "Iniciar sesión";
  nameField.hidden = !signupMode;
  nameInput.disabled = !signupMode;
  nameInput.required = signupMode;
  passwordInput.value = "";
  passwordInput.autocomplete = signupMode ? "new-password" : "current-password";
  if (signupMode) passwordInput.minLength = 6;
  else passwordInput.removeAttribute("minlength");
  submitButton.textContent = signupMode ? "Crear cuenta" : "Entrar";
  switchButton.textContent = signupMode ? "Ya tengo una cuenta" : "Crear una cuenta";
  showMessage("");
}

function setBusy(busy) {
  form.setAttribute("aria-busy", String(busy));
  submitButton.disabled = closeButton.disabled = switchButton.disabled = busy;
  submitButton.textContent = busy ? "Un momento…" : (creatingAccount ? "Crear cuenta" : "Entrar");
}

function openDialog() {
  form.reset();
  setMode(false);
  if (!dialog.open) dialog.showModal();
  emailInput.focus();
}

function authErrorMessage(error) {
  const code = error?.status ?? error?.cause?.status;
  if (!creatingAccount && (code === 400 || code === 401)) {
    return "No pudimos iniciar sesión. Revisa el correo, la contraseña y si confirmaste tu correo.";
  }
  if (creatingAccount && code === 403) return "Por ahora no se pueden crear cuentas nuevas.";
  if (creatingAccount && code === 422) return "No se pudo crear la cuenta. Revisa el correo y usa una contraseña de al menos 6 caracteres.";
  if (code === 429) return "Hubo demasiados intentos. Espera un momento y vuelve a intentarlo.";
  return "No pudimos conectar con el servicio de acceso. Inténtalo de nuevo en unos minutos.";
}

openButton.addEventListener("click", openDialog);
closeButton.addEventListener("click", () => dialog.close());
switchButton.addEventListener("click", () => {
  setMode(!creatingAccount);
  (creatingAccount ? nameInput : emailInput).focus();
});
dialog.addEventListener("cancel", event => {
  if (submitButton.disabled) event.preventDefault();
});
dialog.addEventListener("close", () => form.reset());

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (submitButton.disabled) return;
  const name = nameInput.value.trim();
  if (creatingAccount && !name) {
    showMessage("Escribe el nombre que quieres usar en el saludo.", true);
    nameInput.focus();
    return;
  }
  showMessage("");
  setBusy(true);
  try {
    const email = emailInput.value.trim();
    if (creatingAccount) {
      await signup(email, passwordInput.value, { full_name: name });
    }
    const user = creatingAccount ? await getUser() : await login(email, passwordInput.value);
    if (user) {
      renderUser(user);
      dialog.close();
      logoutButton.focus();
    } else {
      setMode(false);
      showMessage("Revisa tu correo y abre el enlace de confirmación. Después podrás iniciar sesión.");
      emailInput.focus();
    }
  } catch (error) {
    showMessage(authErrorMessage(error), true);
  } finally {
    passwordInput.value = "";
    setBusy(false);
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  status.textContent = "";
  try {
    await logout();
    renderUser(null);
    openButton.focus();
  } catch {
    status.textContent = "No se pudo cerrar la sesión. Inténtalo de nuevo.";
  } finally {
    logoutButton.disabled = false;
  }
});

onAuthChange((_event, user) => renderUser(user));

async function initialize() {
  let confirmationFailed = false;
  try {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.has("confirmation_token")) await handleAuthCallback();
  } catch {
    history.replaceState(null, "", window.location.pathname + window.location.search);
    confirmationFailed = true;
  }
  renderUser(await getUser());
  openButton.disabled = false;
  if (confirmationFailed && !openButton.hidden) {
    openDialog();
    showMessage("No se pudo confirmar el correo. Comprueba que el enlace sea válido o intenta iniciar sesión.", true);
  }
}

initialize();
