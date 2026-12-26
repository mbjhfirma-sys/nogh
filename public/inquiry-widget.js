/**
 * Embeddable contact-form widget for app/api/public/inquiries/[formKey]/route.ts.
 * Vanilla JS, no build step - served as a static asset and loaded directly via
 * <script src=".../inquiry-widget.js" data-key="...">.
 *
 * Usage (see components/settings/embed-form-panel.tsx for the exact snippet):
 *   <div id="simpledesk-inquiry-form"></div>
 *   <script src="https://app.example.dk/inquiry-widget.js" data-key="KEY"></script>
 */
(function () {
  "use strict";

  var currentScript = document.currentScript;
  if (!currentScript) return;
  var formKey = currentScript.getAttribute("data-key");
  if (!formKey) return;

  var apiBase = new URL(currentScript.src, window.location.href).origin;
  var container = document.getElementById("simpledesk-inquiry-form");
  if (!container) return;

  function field(labelText, inputAttrs) {
    var wrapper = document.createElement("div");
    wrapper.style.marginBottom = "12px";

    var label = document.createElement("label");
    label.textContent = labelText;
    label.style.display = "block";
    label.style.marginBottom = "4px";
    label.style.fontSize = "14px";

    var input = document.createElement(inputAttrs.tag === "textarea" ? "textarea" : "input");
    for (var key in inputAttrs) {
      if (key === "tag") continue;
      input.setAttribute(key, inputAttrs[key]);
    }
    input.style.width = "100%";
    input.style.boxSizing = "border-box";
    input.style.padding = "8px";
    input.style.border = "1px solid #ccc";
    input.style.borderRadius = "6px";
    input.style.font = "inherit";

    wrapper.appendChild(label);
    wrapper.appendChild(input);
    return { wrapper: wrapper, input: input };
  }

  var form = document.createElement("form");

  var subject = field("Emne *", { tag: "input", type: "text", name: "subject", required: "required" });
  var contactName = field("Navn", { tag: "input", type: "text", name: "contactName" });
  var contactEmail = field("E-mail", { tag: "input", type: "email", name: "contactEmail" });
  var contactPhone = field("Telefon", { tag: "input", type: "tel", name: "contactPhone" });
  var description = field("Besked", { tag: "textarea", name: "description", rows: "4" });

  // Honeypot: hidden from a real visitor via CSS (not type="hidden", which some
  // bots skip filling), named "website" to match the route's own check.
  var honeypot = document.createElement("input");
  honeypot.setAttribute("type", "text");
  honeypot.setAttribute("name", "website");
  honeypot.setAttribute("tabindex", "-1");
  honeypot.setAttribute("autocomplete", "off");
  honeypot.style.position = "absolute";
  honeypot.style.left = "-9999px";
  honeypot.setAttribute("aria-hidden", "true");

  var submitButton = document.createElement("button");
  submitButton.type = "submit";
  submitButton.textContent = "Send henvendelse";
  submitButton.style.padding = "8px 16px";
  submitButton.style.border = "none";
  submitButton.style.borderRadius = "6px";
  submitButton.style.background = "#111827";
  submitButton.style.color = "#fff";
  submitButton.style.cursor = "pointer";
  submitButton.style.font = "inherit";

  var errorText = document.createElement("p");
  errorText.style.color = "#b91c1c";
  errorText.style.fontSize = "14px";
  errorText.style.display = "none";

  [subject, contactName, contactEmail, contactPhone, description].forEach(function (f) {
    form.appendChild(f.wrapper);
  });
  form.appendChild(honeypot);
  form.appendChild(errorText);
  form.appendChild(submitButton);

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    errorText.style.display = "none";
    submitButton.disabled = true;

    fetch(apiBase + "/api/public/inquiries/" + encodeURIComponent(formKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: subject.input.value,
        contactName: contactName.input.value,
        contactEmail: contactEmail.input.value,
        contactPhone: contactPhone.input.value,
        description: description.input.value,
        website: honeypot.value,
      }),
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (data) {
        // The route always responds {ok:true} on anything it's willing to say
        // more about - there is no "ok:false" to branch on.
        if (data && data.ok) {
          container.innerHTML = "";
          var thanks = document.createElement("p");
          thanks.textContent = "Tak for din henvendelse! Vi vender tilbage hurtigst muligt.";
          container.appendChild(thanks);
        } else {
          errorText.textContent = "Noget gik galt. Prøv igen.";
          errorText.style.display = "block";
          submitButton.disabled = false;
        }
      })
      .catch(function () {
        errorText.textContent = "Noget gik galt. Prøv igen.";
        errorText.style.display = "block";
        submitButton.disabled = false;
      });
  });

  container.appendChild(form);
})();
