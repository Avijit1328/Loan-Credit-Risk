"""Export the full dashboard as an HTML file that runs without a server."""

from base64 import b64encode
from pathlib import Path

from app import app, loan_csv, render_dashboard, study
from model import FIELDS, MODERATE_THRESHOLD, REVIEW_THRESHOLD, SEGMENT_COLUMNS, SEGMENT_NAMES

ROOT = Path(__file__).resolve().parent


def export_dashboard():
    risk_scaler = study.risk_model.named_steps["standardscaler"]
    logistic = study.risk_model.named_steps["logisticregression"]
    segment_scaler = study.segment_model.named_steps["standardscaler"]
    kmeans = study.segment_model.named_steps["kmeans"]

    model = {
        "fields": list(FIELDS),
        "risk": {
            "means": risk_scaler.mean_.tolist(),
            "scales": risk_scaler.scale_.tolist(),
            "coefficients": logistic.coef_[0].tolist(),
            "intercept": float(logistic.intercept_[0]),
        },
        "segments": {
            "columns": SEGMENT_COLUMNS,
            "means": segment_scaler.mean_.tolist(),
            "scales": segment_scaler.scale_.tolist(),
            "centers": kmeans.cluster_centers_.tolist(),
            "names": [SEGMENT_NAMES[study.segment_ids.index(index)] for index in range(len(SEGMENT_NAMES))],
        },
        "thresholds": {
            "moderate": MODERATE_THRESHOLD,
            "higher": int(100 * REVIEW_THRESHOLD),
        },
    }
    csv = b64encode(loan_csv().encode("utf-8")).decode("ascii")
    assets = {
        "styles": (ROOT / "static" / "styles.css").read_text(encoding="utf-8"),
        "script": (ROOT / "static" / "dashboard.js").read_text(encoding="utf-8"),
        "csv_url": f"data:text/csv;charset=utf-8;base64,{csv}",
        "model": model,
    }
    with app.app_context():
        html = render_dashboard(offline=assets)
    return "\n".join(line.rstrip() for line in html.splitlines()) + "\n"


if __name__ == "__main__":
    output = ROOT / "creditlens.html"
    output.write_text(export_dashboard(), encoding="utf-8")
    print(f"Exported {output.name}")
