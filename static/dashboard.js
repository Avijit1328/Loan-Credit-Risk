const navLinks = Array.from(document.querySelectorAll("nav a"));
const sidebar = document.querySelector(".sidebar");
const topbar = document.querySelector(".topbar");
const sections = navLinks.slice(1).map((link) => document.querySelector(link.hash));

function markLocation(hash) {
  navLinks.forEach((link) => {
    if (link.hash === hash) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

let navigationFrame;
function updateNavigation() {
  navigationFrame = undefined;
  const headerHeight = window.innerWidth <= 870 ? sidebar.offsetHeight : topbar.offsetHeight;
  let current = "#overview";

  sections.forEach((section) => {
    if (section.getBoundingClientRect().top <= headerHeight + 28) {
      current = "#" + section.id;
    }
  });

  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
    const lastSection = sections[sections.length - 1];
    if (lastSection.getBoundingClientRect().top < window.innerHeight / 2) {
      current = "#" + lastSection.id;
    }
  }
  markLocation(current);
}

function scheduleNavigationUpdate() {
  if (navigationFrame === undefined) {
    navigationFrame = window.requestAnimationFrame(updateNavigation);
  }
}

const initialAnchor = document.getElementById(window.location.hash.slice(1));
const initialSection = initialAnchor && initialAnchor.closest(".dashboard-section[id]");
markLocation(initialSection ? "#" + initialSection.id : "#overview");
window.addEventListener("scroll", scheduleNavigationUpdate, { passive: true });
window.addEventListener("resize", scheduleNavigationUpdate);
window.addEventListener("hashchange", scheduleNavigationUpdate);

const bands = Array.from(document.querySelectorAll(".score-bar"));
const bandLabel = document.querySelector("#band-label");
const bandRate = document.querySelector("#band-rate");
const bandCount = document.querySelector("#band-count");

function selectBand(selected) {
  bands.forEach((band) => band.setAttribute("aria-pressed", String(band === selected)));
  bandLabel.textContent = selected.dataset.band;
  bandRate.textContent = selected.dataset.rate + "%";
  bandCount.textContent = selected.dataset.count + " loans";
}

bands.forEach((band, index) => {
  band.disabled = false;
  band.addEventListener("click", () => selectBand(band));
  band.addEventListener("keydown", (event) => {
    let nextIndex;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = Math.max(0, index - 1);
        break;
      case "ArrowRight":
        nextIndex = Math.min(bands.length - 1, index + 1);
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = bands.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    bands[nextIndex].focus();
    selectBand(bands[nextIndex]);
  });
});

const form = document.querySelector("#assessment-form");
const submitButton = form.querySelector('[type="submit"]');
const submitLabel = document.querySelector("#submit-label");
const resetLink = document.querySelector("#reset-example");
const formError = document.querySelector("#form-error");
const sampleFieldset = document.querySelector("#sample-profiles");
const sampleButtons = Array.from(sampleFieldset.querySelectorAll("button"));
const resultPanel = document.querySelector("#assessment-result");
const resultContext = document.querySelector("#result-context");
const resultStatus = document.querySelector("#assessment-status");
const probability = document.querySelector("#probability");
const riskLabel = document.querySelector("#risk-label span");
const riskScale = document.querySelector(".risk-scale");
const predictedSegment = document.querySelector("#predicted-segment");
const segmentCards = Array.from(document.querySelectorAll(".segment-card"));
const example = JSON.parse(document.querySelector("#assessment-example").textContent);
const samples = JSON.parse(document.querySelector("#assessment-samples").textContent);
const fields = Object.keys(example.fields);
const offlineData = document.querySelector("#offline-model");
const offlineModel = offlineData ? JSON.parse(offlineData.textContent) : null;

function readProfile() {
  const profile = {};
  fields.forEach((field) => {
    profile[field] = form.elements.namedItem(field).value;
  });
  return profile;
}

let lastAssessment = readProfile();

function profilesMatch(first, second) {
  return fields.every((field) => first[field] !== "" && Number(first[field]) === Number(second[field]));
}

function updateProfileStatus() {
  const profile = readProfile();
  resultStatus.hidden = profilesMatch(profile, lastAssessment);
  sampleButtons.forEach((button) => {
    const sample = samples[Number(button.dataset.sample)];
    button.setAttribute("aria-pressed", String(profilesMatch(profile, sample.fields)));
  });
}

function applyProfile(profile) {
  fields.forEach((field) => {
    form.elements.namedItem(field).value = profile[field];
  });
  formError.hidden = true;
  updateProfileStatus();
}

function assessOffline(profile, model) {
  // Use the fitted scaler and model parameters exported by Python.
  const { risk, segments, thresholds } = model;
  const logOdds = risk.coefficients.reduce((sum, coefficient, index) => {
    const scaled = (profile[index] - risk.means[index]) / risk.scales[index];
    return sum + coefficient * scaled;
  }, risk.intercept);
  const probability = Math.round(1000 / (1 + Math.exp(-logOdds))) / 10;

  const scaledProfile = segments.columns.map((column, index) => (
    (profile[column] - segments.means[index]) / segments.scales[index]
  ));
  const distances = segments.centers.map((center) => center.reduce((sum, coordinate, index) => {
    const difference = scaledProfile[index] - coordinate;
    return sum + difference * difference;
  }, 0));
  const cluster = distances.indexOf(Math.min(...distances));

  let level = "Lower";
  if (probability >= thresholds.higher) {
    level = "Higher";
  } else if (probability >= thresholds.moderate) {
    level = "Moderate";
  }
  return { probability, risk: level, segment: segments.names[cluster] };
}

function showResult(result, context, profile) {
  lastAssessment = profile;
  resultContext.textContent = context;
  probability.textContent = result.probability.toFixed(1) + "%";
  riskLabel.textContent = result.risk + " risk";
  resultPanel.dataset.risk = result.risk.toLowerCase();
  riskScale.style.setProperty("--position", result.probability + "%");
  predictedSegment.textContent = result.segment;
  const segment = segmentCards.find((card) => card.dataset.segment === result.segment);
  predictedSegment.setAttribute("href", "#" + (segment ? segment.id : "segments"));
  updateProfileStatus();
}

function showError(message) {
  formError.textContent = message;
  formError.hidden = false;
}

form.addEventListener("input", updateProfileStatus);
sampleButtons.forEach((button) => {
  button.addEventListener("click", () => applyProfile(samples[Number(button.dataset.sample)].fields));
});
sampleFieldset.hidden = false;

form.addEventListener("submit", async (event) => {
  if (!offlineModel && !window.fetch) return;
  event.preventDefault();
  if (submitButton.disabled) return;
  formError.hidden = true;
  submitButton.disabled = true;
  submitLabel.textContent = "Calculating…";
  resultPanel.setAttribute("aria-busy", "true");

  const profile = readProfile();
  try {
    let result;
    if (offlineModel) {
      const values = offlineModel.fields.map((field) => Number(profile[field]));
      result = assessOffline(values, offlineModel);
    } else {
      const response = await fetch(form.getAttribute("data-api"), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      result = await response.json();
      if (!response.ok) {
        showError(result.error || "The assessment failed. Please try again.");
        return;
      }
    }

    showResult(result, "Based on the submitted borrower profile", profile);
    if (window.innerWidth <= 630 && profilesMatch(readProfile(), profile)) {
      resultPanel.focus({ preventScroll: true });
      resultPanel.scrollIntoView({ block: "start" });
    }
  } catch (error) {
    showError("The assessment could not be completed. Please try again.");
  } finally {
    submitButton.disabled = false;
    submitLabel.textContent = "Calculate risk";
    resultPanel.removeAttribute("aria-busy");
  }
});

resetLink.addEventListener("click", (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  applyProfile(example.fields);
  showResult(example.assessment, "Based on the example borrower", example.fields);
});

if (offlineModel) submitButton.disabled = false;
updateProfileStatus();
