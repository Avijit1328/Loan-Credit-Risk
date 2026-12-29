"""Serve the CreditLens dashboard and its synthetic dataset."""

import argparse
import csv
import io

from flask import Flask, Response, jsonify, render_template, request

from model import EXAMPLE, FIELDS, REVIEW_THRESHOLD, LoanStudy

app = Flask(__name__)
study = LoanStudy()


@app.get("/")
def dashboard():
    return render_template(
        "index.html",
        total=len(study.loans),
        default_rate=100 * study.defaulted.mean(),
        bands=study.score_bands(),
        segments=study.segments,
        metrics=study.metrics,
        threshold=int(100 * REVIEW_THRESHOLD),
        fields=FIELDS,
        example=EXAMPLE,
        assessment=study.assess(EXAMPLE),
    )


@app.post("/api/assess")
def assess():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Enter values for all five fields."), 400

    profile = {}
    for field, (low, high) in FIELDS.items():
        label = field.replace("_", " ").capitalize()
        raw_value = payload.get(field)
        try:
            if isinstance(raw_value, bool):
                raise ValueError
            value = float(raw_value)
        except (TypeError, ValueError, OverflowError):
            return jsonify(error=f"{label} must be a number."), 400
        if not low <= value <= high:
            return jsonify(error=f"{label} must be between {low:,} and {high:,}."), 400
        if field in {"credit_score", "loan_term"} and not value.is_integer():
            return jsonify(error=f"{label} must be a whole number."), 400
        profile[field] = value
    return jsonify(study.assess(profile))


@app.get("/data/loans.csv")
def download_data():
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["loan_id", *FIELDS, "defaulted", "split"])
    for index, (loan, defaulted) in enumerate(zip(study.loans, study.defaulted)):
        score, income, amount, debt, term = loan
        split = "test" if index in study.test_rows else "train"
        writer.writerow([index + 1, int(score), int(income), int(amount), debt, int(term), defaulted, split])
    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=synthetic_loans.csv"},
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    app.run(host=args.host, port=args.port)
