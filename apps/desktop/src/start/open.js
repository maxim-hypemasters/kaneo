const address = document.querySelector("input");
const error = document.getElementById("error");
const button = document.querySelector("button");
window.hypehub.saved().then((value) => {
  if (!address.value) address.value = value;
});
address.addEventListener("input", () => {
  error.hidden = true;
  address.removeAttribute("aria-invalid");
});
document.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  if (await window.hypehub.open(address.value.trim())) return;
  button.disabled = false;
  error.hidden = false;
  address.setAttribute("aria-invalid", "true");
  address.focus();
});
