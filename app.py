"""Serve the CreditLens dashboard and its synthetic dataset."""

import argparse
import csv
import io

from flask import Flask, Response, jsonify, render_template, request, send_from_directory

from model import EXAMPLE, FIELDS, MODERATE_THRESHOLD, REVIEW_THRESHOLD, LoanStudy

app = Flask(__name__)
study = LoanStudy()
SAMPLE_PROFILES = (
    {"name": "Example", "fields": EXAMPLE},
    {"name": "Strong credit", "fields": {
        **EXAMPLE, "credit_score": 770, "annual_income": 98_000,
        "loan_amount": 18_000, "debt_to_income": 17,
    }},
    {"name": "High debt burden", "fields": {
        **EXAMPLE, "credit_score": 570, "annual_income": 34_000,
        "loan_amount": 21_000, "debt_to_income": 55, "loan_term": 48,
    }},
)


@app.get("/")
def dashboard():
    return render_dashboard()


def render_dashboard(profile=None, *, error=None, offline=None):
    example_assessment = study.assess(EXAMPLE)
    return render_template(
        "index.html",
        total=len(study.loans),
        default_rate=100 * study.defaulted.mean(),
        bands=study.score_bands(),
        segments=study.segments,
        metrics=study.metrics,
        moderate_threshold=MODERATE_THRESHOLD,
        threshold=int(100 * REVIEW_THRESHOLD),
        fields=FIELDS,
        form_values=profile or EXAMPLE,
        example={"fields": EXAMPLE, "assessment": example_assessment},
        samples=SAMPLE_PROFILES,
        assessment=study.assess(profile) if profile is not None else example_assessment,
        submitted=profile is not None,
        form_error=error,
        offline=offline,
    )


@app.post("/api/assess")
def assess():
    try:
        profile = read_profile(request.get_json(silent=True))
    except ValueError as error:
        return jsonify(error=str(error)), 400
    return jsonify(study.assess(profile))


@app.post("/assessment")
def assess_form():
    try:
        profile = read_profile(request.form.to_dict())
    except ValueError as error:
        return render_dashboard(error=str(error)), 400
    return render_dashboard(profile)


def read_profile(payload):
    if not isinstance(payload, dict):
        raise ValueError("Enter values for all five fields.")

    profile = {}
    for field, (low, high) in FIELDS.items():
        label = field.replace("_", " ").capitalize()
        raw_value = payload.get(field)
        try:
            if isinstance(raw_value, bool):
                raise ValueError
            value = float(raw_value)
        except (TypeError, ValueError, OverflowError) as error:
            raise ValueError(f"{label} must be a number.") from error
        if not low <= value <= high:
            raise ValueError(f"{label} must be between {low:,} and {high:,}.")
        if field in {"credit_score", "loan_term"} and not value.is_integer():
            raise ValueError(f"{label} must be a whole number.")
        profile[field] = value
    return profile


def loan_csv():
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["loan_id", *FIELDS, "defaulted", "split"])
    for index, (loan, defaulted) in enumerate(zip(study.loans, study.defaulted)):
        score, income, amount, debt, term = loan
        split = "test" if index in study.test_rows else "train"
        writer.writerow([index + 1, int(score), int(income), int(amount), debt, int(term), defaulted, split])
    return output.getvalue()


@app.get("/data/loans.csv")
def download_data():
    return Response(
        loan_csv(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=synthetic_loans.csv"},
    )


@app.get("/offline")
def download_dashboard():
    return send_from_directory(app.root_path, "creditlens.html", as_attachment=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    app.run(host=args.host, port=args.port)
