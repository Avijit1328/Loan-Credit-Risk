const chart = document.querySelector("#default-chart");
const bands = JSON.parse(document.querySelector("#chart-data").textContent);

function drawChart() {
  const { width, height } = chart.getBoundingClientRect();
  if (width === 0 || height === 0) return;

  const pixelRatio = window.devicePixelRatio || 1;
  chart.width = Math.round(width * pixelRatio);
  chart.height = Math.round(height * pixelRatio);
  const ctx = chart.getContext("2d");
  if (!ctx) return;
  ctx.scale(pixelRatio, pixelRatio);

  const left = 34;
  const right = width - 29;
  const top = 24;
  const bottom = height - 25;
  const maxRate = Math.max(...bands.map((band) => band.rate));
  const ceiling = 20 * Math.ceil(maxRate / 20);
  const y = (rate) => bottom - (rate / ceiling) * (bottom - top);
  const points = bands.map((band, index) => ({
    x: left + index * (right - left) / (bands.length - 1),
    y: y(band.rate),
  }));

  ctx.font = "10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (let rate = 0; rate <= ceiling; rate += ceiling / 4) {
    ctx.strokeStyle = "#e3e9f4";
    ctx.beginPath();
    ctx.moveTo(left, y(rate));
    ctx.lineTo(right, y(rate));
    ctx.stroke();
    ctx.fillStyle = "#5f6d85";
    ctx.fillText(`${rate}%`, left - 7, y(rate));
  }

  const area = ctx.createLinearGradient(0, top, 0, bottom);
  area.addColorStop(0, "#4a74ef42");
  area.addColorStop(1, "#4a74ef05");
  ctx.beginPath();
  ctx.moveTo(points[0].x, bottom);
  for (const point of points) ctx.lineTo(point.x, point.y);
  ctx.lineTo(points[points.length - 1].x, bottom);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
  ctx.strokeStyle = "#345bdc";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.stroke();

  ctx.textAlign = "center";
  points.forEach((point, index) => {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#2649be";
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.fillText(`${bands[index].rate}%`, point.x, point.y - 12);
    ctx.fillStyle = "#5f6d85";
    ctx.font = `${width < 380 ? 9 : 10}px system-ui, sans-serif`;
    ctx.fillText(bands[index].label, point.x, bottom + 17);
  });
  chart.parentElement.classList.add("chart-ready");
  document.querySelector(".chart-legend").hidden = false;
}
drawChart();
if (window.ResizeObserver) {
  new ResizeObserver(drawChart).observe(chart.parentElement);
}
window.addEventListener("resize", drawChart);

const navLinks = document.querySelectorAll("nav a");
function markLocation() {
  for (const link of navLinks) {
    if (link.hash === (window.location.hash || "#overview")) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}
window.addEventListener("hashchange", markLocation);
markLocation();

const form = document.querySelector("#assessment-form");
const submitButton = form.querySelector('[type="submit"]');
const resetLink = document.querySelector("#reset-example");
const formError = document.querySelector("#form-error");
const resultContext = document.querySelector("#result-context");
const probability = document.querySelector("#probability");
const riskLabel = document.querySelector("#risk-label");
const riskMeter = document.querySelector("#risk-meter");
const predictedSegment = document.querySelector("#predicted-segment");
const example = JSON.parse(document.querySelector("#assessment-example").textContent);
const offlineData = document.querySelector("#offline-model");
const offlineModel = offlineData ? JSON.parse(offlineData.textContent) : null;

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

function showResult(result, context) {
  resultContext.textContent = context;
  probability.textContent = `${result.probability.toFixed(1)}%`;
  riskLabel.textContent = `${result.risk} risk`;
  riskLabel.className = `risk-badge ${result.risk.toLowerCase()}`;
  riskMeter.style.width = `${result.probability}%`;
  predictedSegment.textContent = result.segment;
}

form.addEventListener("submit", async (event) => {
  if (!offlineModel && !window.fetch) return;
  event.preventDefault();
  formError.hidden = true;
  submitButton.disabled = true;
  try {
    const profile = {};
    Object.keys(example.fields).forEach((field) => {
      profile[field] = form.elements.namedItem(field).value;
    });
    if (offlineModel) {
      const values = offlineModel.fields.map((field) => Number(profile[field]));
      showResult(assessOffline(values, offlineModel), "Based on the submitted borrower profile");
      return;
    }

    const response = await fetch(form.getAttribute("data-api"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (response.ok) {
      showResult(await response.json(), "Based on the submitted borrower profile");
    } else {
      const result = await response.json();
      formError.textContent = result.error || "The assessment failed. Please try again.";
      formError.hidden = false;
    }
  } catch (error) {
    formError.textContent = "The assessment could not be completed. Please try again.";
    formError.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});

resetLink.addEventListener("click", (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  Object.keys(example.fields).forEach((field) => {
    form.elements.namedItem(field).value = example.fields[field];
  });
  formError.hidden = true;
  showResult(example.assessment, "Based on the example borrower");
});

if (offlineModel) submitButton.disabled = false;
